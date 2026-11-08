import UIKit
import Capacitor
import AuthenticationServices
import CryptoKit

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        // A janela e o MainViewController vêm do Main.storyboard (UISceneStoryboardFile).
        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}

/// Ecrã principal do Capacitor, com os plugins próprios da app registados.
class MainViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(AppleSignInPlugin())
    }
}

/// "Iniciar sessão com a Apple" nativo (AuthenticationServices).
/// Devolve o identityToken para o Supabase (`signInWithIdToken`) e o authorizationCode (o servidor troca-o por um
/// refresh_token para revogar o acesso quando a conta é apagada). Recebe o nonce em bruto e envia
/// à Apple o seu SHA-256, como o Supabase espera.
@objc(AppleSignInPlugin)
public class AppleSignInPlugin: CAPPlugin, CAPBridgedPlugin, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    public let identifier = "AppleSignInPlugin"
    public let jsName = "AppleSignIn"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "authorize", returnType: CAPPluginReturnPromise)
    ]

    private var pending: CAPPluginCall?

    @objc func authorize(_ call: CAPPluginCall) {
        let request = ASAuthorizationAppleIDProvider().createRequest()
        request.requestedScopes = [.fullName, .email]
        if let raw = call.getString("nonce"), !raw.isEmpty {
            let digest = SHA256.hash(data: Data(raw.utf8))
            request.nonce = digest.map { String(format: "%02x", $0) }.joined()
        }
        pending = call
        DispatchQueue.main.async {
            let controller = ASAuthorizationController(authorizationRequests: [request])
            controller.delegate = self
            controller.presentationContextProvider = self
            controller.performRequests()
        }
    }

    public func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        return bridge?.webView?.window ?? ASPresentationAnchor()
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        defer { pending = nil }
        guard let cred = authorization.credential as? ASAuthorizationAppleIDCredential,
              let data = cred.identityToken,
              let token = String(data: data, encoding: .utf8) else {
            pending?.reject("A Apple não devolveu o token de sessão.")
            return
        }
        pending?.resolve([
            "identityToken": token,
            "authorizationCode": cred.authorizationCode.flatMap { String(data: $0, encoding: .utf8) } ?? "",
            "givenName": cred.fullName?.givenName ?? "",
            "familyName": cred.fullName?.familyName ?? "",
            "email": cred.email ?? ""
        ])
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        defer { pending = nil }
        if (error as? ASAuthorizationError)?.code == .canceled {
            pending?.reject("Cancelado.", "CANCELED")
        } else {
            pending?.reject(error.localizedDescription, "FAILED")
        }
    }
}

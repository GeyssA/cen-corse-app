import UIKit
import Capacitor

/// Cycle de vie par « scènes » (UIScene), obligatoire pour les apps compilées avec le SDK iOS 27 :
/// sans lui, iOS 27 / iPadOS 27 refuse de lancer l'app (plantage au démarrage).
/// Capacitor 7 n'a pas de SceneDelegateProxy : on relaie les ouvertures d'URL (retour OAuth
/// cencorse://…) et les liens universels vers ApplicationDelegateProxy, comme le faisait l'AppDelegate.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {

    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        let window = UIWindow(windowScene: windowScene)
        window.rootViewController = CAPBridgeViewController()
        self.window = window
        window.makeKeyAndVisible()

        // App lancée « à froid » par une URL ou un lien universel.
        if let url = connectionOptions.urlContexts.first?.url {
            openURL(url, options: connectionOptions.urlContexts.first?.options)
        }
        if let userActivity = connectionOptions.userActivities.first {
            continueUserActivity(userActivity)
        }
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        guard let context = URLContexts.first else { return }
        openURL(context.url, options: context.options)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        continueUserActivity(userActivity)
    }

    private func openURL(_ url: URL, options: UIScene.OpenURLOptions?) {
        var appOptions: [UIApplication.OpenURLOptionsKey: Any] = [:]
        if let source = options?.sourceApplication {
            appOptions[.sourceApplication] = source
        }
        _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, open: url, options: appOptions)
    }

    private func continueUserActivity(_ userActivity: NSUserActivity) {
        _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, continue: userActivity, restorationHandler: { _ in })
    }
}

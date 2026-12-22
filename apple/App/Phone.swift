#if os(iOS)
import UIKit
import WebKit

@main
final class Phone: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, configurationForConnecting session: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Editor", sessionRole: session.role)
        config.delegateClass = EditorScene.self
        return config
    }
}

final class EditorScene: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private var editor: PeelroomEditor?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene, let root = Bundle.main.url(forResource: "web", withExtension: nil)
        else { return }
        let window = UIWindow(windowScene: scene)
        let controller = UIViewController()
        let editor = PeelroomEditor(webRoot: root)
        self.editor = editor
        self.window = window
        window.overrideUserInterfaceStyle = .dark
        controller.view = editor.view
        editor.presenter = controller
        editor.onError = { [weak controller] error in
            let alert = UIAlertController(title: "Peelroom", message: error.localizedDescription, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "OK", style: .default))
            controller?.present(alert, animated: true)
        }
        window.rootViewController = controller
        window.makeKeyAndVisible()
        editor.receive(options.urlContexts.map(\.url))
    }

    func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
        editor?.receive(contexts.map(\.url))
    }

    func sceneDidEnterBackground(_ scene: UIScene) { editor?.discardAnalysis() }
}
#endif

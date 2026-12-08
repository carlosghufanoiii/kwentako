import SwiftUI
import UIKit
import Capacitor

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        KwentaKoViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

// The web view, plus KwentaKo's own native plugin (registered here so it needs no extra Xcode file).
class KwentaKoViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(KwentaKoPrintPlugin())
    }
}

// window.print() does nothing inside an iOS web view. The web app calls this instead: it opens the iOS
// print sheet (AirPrint, or pinch out on the preview to save or share it as a PDF) for the current page,
// laid out with the page's print styles.
@objc(KwentaKoPrintPlugin)
public class KwentaKoPrintPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "KwentaKoPrintPlugin"
    public let jsName = "KwentaKoPrint"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "print", returnType: CAPPluginReturnPromise)
    ]

    @objc func print(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let webView = self.bridge?.webView else {
                call.reject("The page is not ready to print")
                return
            }
            let info = UIPrintInfo(dictionary: nil)
            info.outputType = .general
            info.jobName = call.getString("name") ?? "KwentaKo"
            let controller = UIPrintInteractionController.shared
            controller.printInfo = info
            controller.printFormatter = webView.viewPrintFormatter()
            let done: UIPrintInteractionController.CompletionHandler = { _, completed, error in
                if let error = error {
                    call.reject(error.localizedDescription)
                } else {
                    call.resolve(["completed": completed])
                }
            }
            if UIDevice.current.userInterfaceIdiom == .pad {
                let rect = CGRect(x: webView.bounds.midX, y: webView.bounds.midY, width: 1, height: 1)
                _ = controller.present(from: rect, in: webView, animated: true, completionHandler: done)
            } else {
                _ = controller.present(animated: true, completionHandler: done)
            }
        }
    }
}

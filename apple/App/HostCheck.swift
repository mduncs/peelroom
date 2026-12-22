#if os(macOS) && PEELROOM_QA
import AppKit
import WebKit

// Compile only in a separate QA bundle. Exercise the actual app's WKWebView,
// bundle scheme, gesture-independent menu dispatch, IndexedDB and compositor.
@MainActor
enum HostCheck {
    // Read a local QA raster and normalized points only. Report intervals
    // and dimensions for an external sampler, never the source or its path.
    static func load(_ editor: PeelroomEditor) async throws -> [String: Any] {
        guard Bundle.main.bundleIdentifier?.hasSuffix(".qa") == true,
              let bytes = try FileHandle.standardInput.readToEnd(),
              let fixture = try JSONSerialization.jsonObject(with: bytes) as? [String: Any]
        else { throw PeelError("Expected a load fixture.") }
        let report = try await editor.view.callAsyncJavaScript(#"""
        const app = window.peelroom;
        const steps=[];
        async function task(label, work) {
          const start=Date.now();
          await work();
          const end=Date.now();
          steps.push({label,start,end});
        }
        await task('example',async()=>{ await app.menu('example'); await app.flush(); });
        const provider=(await app.features()).segment;
        await task('import',async()=>{
          await app.receive([{name:'Source.jpg',dataURL:fixture.image}]);
          await app.menu('select');
          await app.flush();
        });
        const layer=app.inspect().layers[0];
        const input=[layer.sourceWidth,layer.sourceHeight];
        for(let i=0;i<fixture.points.length;i++){
          await task('point '+(i+1),async()=>{
            await app.edit({op:'segment',id:layer.id,points:fixture.points.slice(0,i+1)});
          });
        }
        await task('copy',async()=>{await app.edit({op:'lift',id:layer.id,mode:'copy'})});
        let sizes;
        await task('render selection',async()=>{
          const output=app.render({area:'selection'});
          sizes=[output.width,output.height,output.toDataURL().length];
          output.width=output.height=1;
        });
        await task('autosave',async()=>await app.flush());
        const loops = Math.min(12, Math.max(1,Number(fixture.repetitions)||1));
        for(let attempt=2;attempt<=loops;attempt++){
          await task('repeat '+attempt,async()=>{
            await app.edit({op:'undo'});
            await app.edit({op:'clearMask'});
            await app.menu('select');
            for(let i=0;i<fixture.points.length;i++) {
              await app.edit({op:'segment',id:layer.id,points:fixture.points.slice(0,i+1)});
            }
            await app.edit({op:'lift',id:layer.id,mode:'copy'});
            const image=app.render({area:'selection'});
            if(image.width!==sizes[0]||image.height!==sizes[1])throw Error('Repeat size changed.');
            image.width=image.height=1;
            await app.flush();
          });
        }
        return {ok:app.inspect().layers.length===2,provider,input,sizes,steps};
        """#, arguments: ["fixture": fixture], in: nil, contentWorld: .page)
        guard let data = report as? [String: Any] else { throw PeelError("No timing information returned.") }
        return data
    }

    static func run(_ editor: PeelroomEditor) async throws -> [String: Any] {
        guard Bundle.main.bundleIdentifier?.hasSuffix(".qa") == true else { throw PeelError("Not a QA target.") }
        let initial = try await editor.view.callAsyncJavaScript(#"""
        const app = window.peelroom;
        const reopened=app.project().scene.title==='Host round trip';
        await app.menu('practice');
        const drill=app.inspect(), target=drill.layers.at(-1);
        if(drill.layers.length!==8 || !target.activeMask)throw Error('The practice mask did not open.');
        await app.edit({op:'lift',mode:'copy',front:true,id:target.id});
        const glasses=app.inspect().layers.at(-1);
        await app.menu('undo');
        const lesson=glasses.sourceWidth>620 && app.inspect().layers.at(-1).activeMask;
        await app.menu('example');
        await document.fonts.ready;
        await app.flush();
        const stage=document.querySelector('[data-role=stage]');
        const painted=stage.getContext('2d').getImageData(Math.floor(stage.width/2),Math.floor(stage.height/2),1,1).data[3]===255;
        const info=await PeelNative.capabilities(), packs=await PeelTools.status();
        return {reopened, painted, lesson, count:app.inspect().layers.length, fonts:document.fonts.check('400 24px Anton'),
                picker:info.picker, playground:info.playground, pocket:info.pocket, packs:packs.methods};
        """#, arguments: [:], in: nil, contentWorld: .page)
        var report = initial as? [String: Any] ?? [:]
        try await Task.sleep(for: .milliseconds(360))
        if let file = ProcessInfo.processInfo.environment["PEELROOM_CAPTURE"] {
            let img = try await editor.view.takeSnapshot(configuration: nil)
            guard let tiff = img.tiffRepresentation, let raster = NSBitmapImageRep(data: tiff),
                  let bytes = raster.representation(using: .png, properties: [:])
            else { throw PeelError("No view snapshot.") }
            try bytes.write(to: URL(fileURLWithPath: file), options: .withoutOverwriting)
            report["size"] = [raster.pixelsWide, raster.pixelsHigh]
        }
        // A second, ephemeral Swift host has no access to this workspace's
        // storage, undo or actions. Exercise the public Swift API, not just JS.
        if let url = Bundle.main.url(forResource: "web", withExtension: nil) {
            let other = PeelroomEditor(webRoot: url, storage: nil, example: false)
            try await withCheckedThrowingContinuation { (c: CheckedContinuation<Void, Error>) in
                other.onReady = { [weak other] in
                    other?.onReady = nil; other?.onError = nil; c.resume()
                }
                other.onError = { [weak other] error in
                    other?.onReady = nil; other?.onError = nil; c.resume(throwing: error)
                }
            }
            let original = try await editor.project(includingHistory: false)
            let scene = original["scene"] as? [String: Any]
            let layers = scene?["layers"] as? [[String: Any]]
            guard let layer = layers?[2]["id"] as? String else { throw PeelError("No example cat.") }
            try await editor.edit(["op": "select", "ids": [layer]])
            let part = try await editor.selectedProject()
            let empty = try await other.project()
            let opened = try await other.openProject(empty)
            let received = try await other.insert(part, at: CGPoint(x: 128, y: 128), width: 180)
            let png = try await other.png(area: .selection)
            let image = NSBitmapImageRep(data: png)
            try await other.edit(["op": "undo"])
            let destination = try await other.project()["scene"] as? [String: Any]
            let source = try await editor.project()["scene"] as? [String: Any]
            let kept = (source?["layers"] as? [Any])?.count == 7
            let undone = (destination?["layers"] as? [Any])?.isEmpty == true
            report["nativeTransfer"] = opened && kept && undone && received.count == 1 &&
                received.first != layer && image?.pixelsWide == 180
            try await other.prepareToClose()
        }
        let value = try await editor.view.callAsyncJavaScript(#"""
        const app = window.peelroom;
        const state=app.inspect();
        await app.edit({op:'select',ids:[state.layers[2].id]});
        await app.menu('flipX');
        const reflected=app.inspect().layers[2].flipX;
        await app.menu('undo');
        const restored=!app.inspect().layers[2].flipX;
        await app.edit({op:'title',title:'Host round trip'});
        if(app.flush)await app.flush().catch(()=>{});
        const status=()=>document.querySelector('[data-role=status]').textContent;
        for(let i=0;i<25&&status()==='Saving…';i++)await new Promise(r=>setTimeout(r,200));
        const direct=await new Peel.Shelf('local').current().catch(()=>null);
        return {reflected,restored,save:status(),roundtrip:direct?.project?.scene?.title==='Host round trip',
          hasControls:!!document.querySelector('[data-action=select]')};
        """#, arguments: [:], in: nil, contentWorld: .page)
        if let details = value as? [String: Any] { report.merge(details, uniquingKeysWith: { _, v in v }) }
        try await editor.prepareToClose()
        report["ok"] = report["lesson"] as? Bool == true && report["nativeTransfer"] as? Bool == true && report["painted"] as? Bool == true && report["count"] as? Int == 7 && report["fonts"] as? Bool == true &&
            report["reflected"] as? Bool == true && report["restored"] as? Bool == true &&
            report["hasControls"] as? Bool == true && report["roundtrip"] as? Bool == true
        return report
    }
}
#endif

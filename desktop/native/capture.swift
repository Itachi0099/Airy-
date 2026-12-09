import AppKit
import AudioToolbox
import CoreMedia
import Foundation
import ScreenCaptureKit

final class CaptureOutput: NSObject, SCStreamOutput, SCStreamDelegate {
    func stream(_ stream: SCStream, didOutputSampleBuffer buffer: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .audio, buffer.isValid, CMSampleBufferDataIsReady(buffer),
              let description = CMSampleBufferGetFormatDescription(buffer),
              let format = CMAudioFormatDescriptionGetStreamBasicDescription(description)?.pointee,
              format.mChannelsPerFrame == 1, format.mBitsPerChannel == 32,
              format.mFormatFlags & kAudioFormatFlagIsFloat != 0,
              format.mSampleRate == 48000 else { return }
        try? buffer.withAudioBufferList { list, _ in
            guard let channel = list.first, let data = channel.mData else { return }
            FileHandle.standardOutput.write(Data(bytes: data, count: Int(channel.mDataByteSize)))
        }
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        FileHandle.standardError.write(Data("ScreenCaptureKit stopped: \(error)\n".utf8))
        exit(1)
    }
}

@main
struct AppAudioCapture {
    static func main() async {
        do {
            let args = CommandLine.arguments
            guard args.count >= 2 else { exit(2) }
            if args[1] == "list" {
                let apps = NSWorkspace.shared.runningApplications.filter { $0.activationPolicy == .regular }
                for app in apps {
                    let name = (app.localizedName ?? "").components(separatedBy: .newlines).joined(separator: " ")
                    print("\(app.processIdentifier)\t\(name)")
                }
                return
            }
            guard args.count == 3, args[1] == "capture", let pid = Int32(args[2]) else { exit(2) }
            let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false)
            guard let display = content.displays.first,
                  let application = content.applications.first(where: { $0.processID == pid }) else { exit(3) }
            let filter = SCContentFilter(display: display, including: [application], exceptingWindows: [])
            let config = SCStreamConfiguration()
            config.capturesAudio = true
            config.excludesCurrentProcessAudio = true
            config.sampleRate = 48000
            config.channelCount = 1
            config.width = 2
            config.height = 2
            let output = CaptureOutput()
            let stream = SCStream(filter: filter, configuration: config, delegate: output)
            try stream.addStreamOutput(output, type: .audio, sampleHandlerQueue: DispatchQueue(label: "airy.appaudio"))
            let appExit = DispatchSource.makeProcessSource(identifier: pid, eventMask: .exit,
                                                         queue: DispatchQueue(label: "airy.app-exit"))
            appExit.setEventHandler { exit(0) }
            appExit.resume()
            try await stream.startCapture()
            FileHandle.standardError.write(Data("READY 48000\n".utf8))
            // The parent closes stdin when the capture is released.
            withExtendedLifetime(appExit) {
                _ = FileHandle.standardInput.readDataToEndOfFile()
            }
            try await stream.stopCapture()
        } catch {
            FileHandle.standardError.write(Data("\(error)\n".utf8))
            exit(1)
        }
    }
}

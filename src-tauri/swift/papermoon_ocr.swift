import Foundation
import ImageIO
import Vision

struct OcrBox: Encodable {
    let text: String
    let x: Double
    let y: Double
    let w: Double
    let h: Double
    let confidence: Double
}

func recognizeImageJson(imagePath: String) -> String {
    let url = URL(fileURLWithPath: imagePath)
    guard let src = CGImageSourceCreateWithURL(url as CFURL, nil),
          let cgImage = CGImageSourceCreateImageAtIndex(src, 0, nil) else {
        return "[]"
    }

    var results: [OcrBox] = []
    let request = VNRecognizeTextRequest { req, err in
        if err != nil { return }
        guard let observations = req.results as? [VNRecognizedTextObservation] else { return }
        for obs in observations {
            guard let top = obs.topCandidates(1).first else { continue }
            let box = obs.boundingBox
            let topY = max(0.0, min(1.0, 1.0 - Double(box.origin.y) - Double(box.size.height)))
            results.append(OcrBox(
                text: top.string,
                x: Double(box.origin.x),
                y: topY,
                w: Double(box.size.width),
                h: Double(box.size.height),
                confidence: Double(top.confidence)
            ))
        }
    }

    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = false
    request.recognitionLanguages = ["zh-Hans", "ja-JP", "en-US"]

    let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
    do {
        try handler.perform([request])
    } catch {
        return "[]"
    }

    let encoder = JSONEncoder()
    guard let jsonData = try? encoder.encode(results),
          let jsonString = String(data: jsonData, encoding: .utf8) else {
        return "[]"
    }
    return jsonString
}

let args = CommandLine.arguments
if args.count >= 2 && args[1] == "--serve" {
    // Persistent warm worker mode: read one image path per line, print one JSON line, flush immediately
    while let line = readLine() {
        let trimmed = line.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty { continue }
        if trimmed == "__QUIT__" { break }
        let out = recognizeImageJson(imagePath: trimmed)
        print(out)
        fflush(stdout)
    }
    exit(0)
}

if args.count < 2 {
    fputs("usage: papermoon_ocr <image_path> | --serve\n", stderr)
    exit(1)
}

print(recognizeImageJson(imagePath: args[1]))
fflush(stdout)
exit(0)

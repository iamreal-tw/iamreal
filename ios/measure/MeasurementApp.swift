import SwiftUI
import UIKit

@main
@MainActor
struct MeasurementApp: App {
    @StateObject private var model = MeasurementModel()

    var body: some Scene {
        WindowGroup {
            VStack(alignment: .leading, spacing: 12) {
                Text("證明量測").font(.title.bold()).accessibilityAddTraits(.isHeader)
                Picker("發證金鑰", selection: $model.issuer) {
                    ForEach(Issuer.allCases, id: \.self) { choice in
                        Text("\(choice.rawValue) · RSA-\(choice.rsaBits)").tag(choice)
                    }
                }
                .pickerStyle(.segmented)
                .disabled(model.active != nil)
                Toggle("強制單執行緒", isOn: $model.forceSingle)
                    .disabled(model.active != nil)
                Button {
                    model.start()
                } label: {
                    Text("開始量測").frame(maxWidth: .infinity, minHeight: 28)
                }
                .buttonStyle(.borderedProminent)
                .disabled(model.active != nil)
                if let error = model.storageError { Text(error).foregroundStyle(.red) }
                Divider()
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 16) {
                        ForEach(Array(model.history.enumerated()), id: \.element.id) { index, sample in
                            SampleView(number: model.history.count - index, sample: sample,
                                       running: sample.id == model.active)
                            Divider()
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            .padding()
        }
    }
}

@MainActor
private final class MeasurementModel: ObservableObject {
    @Published var issuer: Issuer = .g2
    @Published var forceSingle = false
    @Published private(set) var history: [Sample] = []
    @Published private(set) var active: UUID?
    @Published private(set) var storageError: String?
    private let journal = MeasurementJournal()

    init() {
        do { history = try journal.history() }
        catch { storageError = "無法讀取量測紀錄" }
    }

    func start() {
        guard active == nil else { return }
        var system = utsname()
        uname(&system)
        let machine = withUnsafeBytes(of: system.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
        let sample = Sample(
            id: UUID(), started: Date(), issuer: issuer, forceSingle: forceSingle, machine: machine,
            os: UIDevice.current.systemVersion, memory: ProcessInfo.processInfo.physicalMemory
        )
        let journal = self.journal
        do { try journal.write(sample) }
        catch {
            storageError = "無法儲存量測紀錄"
            return
        }
        storageError = nil
        history.insert(sample, at: 0)
        active = sample.id
        UIApplication.shared.isIdleTimerDisabled = true

        DispatchQueue.global(qos: .userInitiated).async {
            let result = ProofMeasurement.run(sample) { progress in
                try journal.write(progress)
                DispatchQueue.main.async { self.history[0] = progress }
            }
            let saved = (try? journal.write(result)) != nil
            DispatchQueue.main.async {
                self.history[0] = result
                if !saved { self.storageError = "無法儲存量測結果" }
                self.active = nil
                UIApplication.shared.isIdleTimerDisabled = false
            }
        }
    }
}

private struct SampleView: View {
    let number: Int
    let sample: Sample
    let running: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("第 \(number) 次 · \(sample.issuer.rawValue) · \(sample.forceSingle ? "強制單執行緒" : "預設")")
                .font(.title3.bold())
            Text("\(sample.machine) · iOS \(sample.os)")
            Text("裝置記憶體 \(mib(sample.memory)) MiB")
            Text(status).fontWeight(.semibold)
            if let threads = sample.threads, let memory = sample.availableMemory {
                Text("\(threads) 條執行緒 · 估計可用 \(mib(UInt64(clamping: memory))) MiB")
            }
            if let peak = sample.peak {
                Text("\(sample.status == .running ? "最後記下的" : "")phys_footprint 取樣峰值 \(mib(peak)) MiB")
            } else if !running {
                Text("無 phys_footprint 峰值資料")
            }
            if let digest = sample.maskDigest { Text("遮罩摘要 \(digest)") }
            ForEach(Stage.allCases, id: \.self) { stage in
                if let duration = sample.durations[stage] { Text("\(stage.rawValue)  \(seconds(duration)) 秒") }
            }
            if let elapsed = sample.elapsed { Text("合計  \(seconds(elapsed)) 秒") }
        }
        .font(.system(size: 19).monospacedDigit())
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var status: String {
        switch sample.status {
        case .completed: return "完成出證"
        case .failed: return "失敗 · \(sample.stage.rawValue)\n\(sample.failure ?? "原因未記錄")"
        case .running: return "\(running ? "進行中" : "上次未完成") · \(sample.stage.rawValue)"
        }
    }

    private func mib(_ bytes: UInt64) -> String { String(format: "%.1f", Double(bytes) / 1_048_576) }
    private func seconds(_ nanos: UInt64) -> String { String(format: "%.3f", Double(nanos) / 1_000_000_000) }
}

#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <audioclient.h>
#include <audioclientactivationparams.h>
#include <mmdeviceapi.h>
#include <objbase.h>
#include <propidl.h>
#include <wrl.h>
#include <fcntl.h>
#include <io.h>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <unordered_set>
#include <vector>

using namespace Microsoft::WRL;

class Activation final : public RuntimeClass<RuntimeClassFlags<ClassicCom>,
                                             FtmBase, IActivateAudioInterfaceCompletionHandler> {
public:
    HANDLE event = CreateEventW(nullptr, FALSE, FALSE, nullptr);
    HRESULT status = E_FAIL;
    ComPtr<IAudioClient> client;
    ~Activation() { if (event) CloseHandle(event); }

    HRESULT STDMETHODCALLTYPE ActivateCompleted(IActivateAudioInterfaceAsyncOperation* operation) override {
        ComPtr<IUnknown> result;
        HRESULT activationStatus = E_FAIL;
        status = operation->GetActivateResult(&activationStatus, &result);
        if (SUCCEEDED(status)) status = activationStatus;
        if (SUCCEEDED(status)) status = result.As(&client);
        SetEvent(event);
        return S_OK;
    }
};

BOOL CALLBACK listWindow(HWND window, LPARAM context) {
    if (!IsWindowVisible(window) || !GetWindowTextLengthW(window)) return TRUE;
    DWORD pid = 0;
    GetWindowThreadProcessId(window, &pid);
    auto& seen = *reinterpret_cast<std::unordered_set<DWORD>*>(context);
    if (!pid || !seen.insert(pid).second) return TRUE;
    HANDLE process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (!process) return TRUE;
    wchar_t path[2048];
    DWORD length = ARRAYSIZE(path);
    const BOOL found = QueryFullProcessImageNameW(process, 0, path, &length);
    CloseHandle(process);
    if (found) {
        std::wstring name(path, length);
        name = name.substr(name.find_last_of(L'\\') + 1);
        const int bytes = WideCharToMultiByte(CP_UTF8, 0, name.data(), int(name.size()), nullptr, 0, nullptr, nullptr);
        std::string utf8(bytes, '\0');
        WideCharToMultiByte(CP_UTF8, 0, name.data(), int(name.size()), utf8.data(), bytes, nullptr, nullptr);
        std::printf("%lu\t%s\n", pid, utf8.c_str());
    }
    return TRUE;
}

int capture(DWORD pid, HANDLE process) {
    auto completion = Make<Activation>();
    if (!completion || !completion->event) return 1;
    AUDIOCLIENT_ACTIVATION_PARAMS params = {};
    params.ActivationType = AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK;
    params.ProcessLoopbackParams.TargetProcessId = pid;
    params.ProcessLoopbackParams.ProcessLoopbackMode = PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE;
    PROPVARIANT blob = {};
    blob.vt = VT_BLOB;
    blob.blob.cbSize = sizeof(params);
    blob.blob.pBlobData = reinterpret_cast<BYTE*>(&params);
    ComPtr<IActivateAudioInterfaceAsyncOperation> operation;
    if (FAILED(ActivateAudioInterfaceAsync(VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK,
            __uuidof(IAudioClient), &blob, completion.Get(), &operation)) ||
        WaitForSingleObject(completion->event, 7000) != WAIT_OBJECT_0 || FAILED(completion->status)) return 1;

    WAVEFORMATEX format = {WAVE_FORMAT_PCM, 2, 44100, 176400, 4, 16, 0};
    auto& client = completion->client;
    if (FAILED(client->Initialize(AUDCLNT_SHAREMODE_SHARED,
            AUDCLNT_STREAMFLAGS_LOOPBACK | AUDCLNT_STREAMFLAGS_EVENTCALLBACK | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM,
            0, 0, &format, nullptr))) return 1;
    ComPtr<IAudioCaptureClient> input;
    if (FAILED(client->GetService(IID_PPV_ARGS(&input))) ||
        FAILED(client->SetEventHandle(completion->event)) || FAILED(client->Start())) return 1;

    _setmode(_fileno(stdout), _O_BINARY);
    std::fprintf(stderr, "READY 44100\n");
    std::vector<float> mono;
    HANDLE waits[] = {completion->event, process};
    int result = 0;
    while (WaitForMultipleObjects(2, waits, FALSE, INFINITE) == WAIT_OBJECT_0) {
        UINT32 count = 0;
        while (SUCCEEDED(input->GetNextPacketSize(&count)) && count) {
            BYTE* pcm = nullptr;
            DWORD flags = 0;
            if (FAILED(input->GetBuffer(&pcm, &count, &flags, nullptr, nullptr))) {
                result = 1;
                break;
            }
            mono.assign(count, 0);
            if (!(flags & AUDCLNT_BUFFERFLAGS_SILENT) && pcm) {
                const auto* stereo = reinterpret_cast<const short*>(pcm);
                for (UINT32 i = 0; i < count; ++i)
                    mono[i] = (int(stereo[2*i]) + int(stereo[2*i+1])) / 65536.0f;
            }
            if (FAILED(input->ReleaseBuffer(count)) ||
                std::fwrite(mono.data(), sizeof(float), count, stdout) != count ||
                std::fflush(stdout) == EOF) {
                result = 1;
                break;
            }
        }
        if (result) break;
    }
    client->Stop();
    return result;
}

int main(int argc, char** argv) {
    if (argc == 2 && std::string(argv[1]) == "list") {
        std::unordered_set<DWORD> seen;
        return EnumWindows(listWindow, reinterpret_cast<LPARAM>(&seen)) ? 0 : 1;
    }
    if (argc != 3 || std::string(argv[1]) != "capture") return 2;
    const DWORD pid = std::strtoul(argv[2], nullptr, 10);
    HANDLE process = OpenProcess(SYNCHRONIZE, FALSE, pid);
    if (!process) return 3;
    if (FAILED(CoInitializeEx(nullptr, COINIT_MULTITHREADED))) {
        CloseHandle(process);
        return 1;
    }
    const int result = capture(pid, process);
    CoUninitialize();
    CloseHandle(process);
    return result;
}

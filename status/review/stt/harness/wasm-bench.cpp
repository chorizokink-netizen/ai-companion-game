#include "whisper.h"
#include <emscripten/emscripten.h>
#include <string>
static whisper_context * ctx;
static std::string result;
extern "C" {
EMSCRIPTEN_KEEPALIVE int load_model(const char * path) {
    if (ctx) whisper_free(ctx);
    auto params = whisper_context_default_params();
    params.use_gpu = false;
    ctx = whisper_init_from_file_with_params(path, params);
    return ctx != nullptr;
}
EMSCRIPTEN_KEEPALIVE const char * transcribe(const float * samples, int length, const char * prompt) {
    auto params = whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
    params.language = "uk";
    params.n_threads = 1;
    params.no_context = true;
    params.initial_prompt = prompt;
    params.print_realtime = false;
    params.print_progress = false;
    params.print_timestamps = false;
    params.print_special = false;
    params.no_timestamps = true;
    result.clear();
    if (!ctx || whisper_full(ctx, params, samples, length) != 0) return nullptr;
    for (int i = 0; i < whisper_full_n_segments(ctx); ++i) {
        result += whisper_full_get_segment_text(ctx, i);
    }
    return result.c_str();
}
}

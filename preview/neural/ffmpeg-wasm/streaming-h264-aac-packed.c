// SPDX-License-Identifier: LGPL-2.1-or-later
// Bounded wrapper around FFmpeg’s H.264 and AAC decoders.
// Based on ffmpeg-tiny's configuration, with streaming send/receive instead of thumbnail extraction.
#include <errno.h>
#include <stdint.h>
#include <string.h>
#include <libavcodec/avcodec.h>
#include <libavutil/log.h>
#include <libavutil/mem.h>
#include <libavutil/error.h>
#include <libavutil/pixdesc.h>

static AVCodecContext *decoder;
static AVFrame *picture;

void clip_close(void) {
  av_frame_free(&picture);
  avcodec_free_context(&decoder);
}

int clip_begin(const uint8_t *extra, int size) {
  clip_close();
  if (!extra || size < 7 || size > 65536) return AVERROR(EINVAL);
  av_log_set_level(AV_LOG_QUIET);
  const AVCodec *codec = avcodec_find_decoder(AV_CODEC_ID_H264);
  if (!codec) return AVERROR_DECODER_NOT_FOUND;
  decoder = avcodec_alloc_context3(codec);
  picture = av_frame_alloc();
  if (!decoder || !picture) { clip_close(); return AVERROR(ENOMEM); }
  // H.264 coded width may be padded to 1088; output remains 1080.
  decoder->max_pixels = 1088 * 1920;
  decoder->thread_count = 1;
  decoder->thread_type = 0;
  decoder->flags |= AV_CODEC_FLAG_UNALIGNED;
  decoder->extradata = av_mallocz(size + AV_INPUT_BUFFER_PADDING_SIZE);
  if (!decoder->extradata) { clip_close(); return AVERROR(ENOMEM); }
  memcpy(decoder->extradata, extra, size);
  decoder->extradata_size = size;
  int status = avcodec_open2(decoder, codec, NULL);
  if (status < 0) clip_close();
  return status;
}

int clip_send(uint8_t *data, int length, int timestamp) {
  if (!decoder || !data || length <= 0 || length > 524288 || timestamp < 0)
    return AVERROR(EINVAL);
  AVPacket packet = {0};
  packet.data = data;
  packet.size = length;
  packet.pts = timestamp;
  packet.dts = AV_NOPTS_VALUE;
  return avcodec_send_packet(decoder, &packet);
}

int clip_flush(void) {
  return decoder ? avcodec_send_packet(decoder, NULL) : AVERROR(EINVAL);
}

int clip_receive(void) {
  if (!decoder || !picture) return AVERROR(EINVAL);
  const int status = avcodec_receive_frame(decoder, picture);
  if (status == AVERROR(EAGAIN)) return 1;
  if (status == AVERROR_EOF) return 2;
  if (status < 0) return status;
  if ((picture->format != AV_PIX_FMT_YUV420P && picture->format != AV_PIX_FMT_YUVJ420P) ||
    !((picture->width == 540 && picture->height == 960) ||
      (picture->width == 720 && picture->height == 1280) ||
      (picture->width == 1080 && picture->height == 1920)) ||
    picture->pts < 0 || picture->pts > INT32_MAX) return AVERROR_INVALIDDATA;
  return 0;
}

int clip_width(void) { return picture->width; }
int clip_height(void) { return picture->height; }
int clip_pts(void) { return (int)picture->pts; }
const uint8_t *clip_plane(int index) { return index >= 0 && index < 3 ? picture->data[index] : NULL; }
int clip_stride(int index) { return index >= 0 && index < 3 ? picture->linesize[index] : 0; }
int clip_matrix(void) { return picture->colorspace; }
int clip_range(void) { return picture->color_range; }

static AVCodecContext *aac;
static AVFrame *sound;

void aac_close(void) {
  av_frame_free(&sound);
  avcodec_free_context(&aac);
}

int aac_begin(const uint8_t *extra, int size) {
  aac_close();
  if (!extra || size < 2 || size > 32) return AVERROR(EINVAL);
  av_log_set_level(AV_LOG_QUIET);
  const AVCodec *codec = avcodec_find_decoder(AV_CODEC_ID_AAC);
  if (!codec) return AVERROR_DECODER_NOT_FOUND;
  aac = avcodec_alloc_context3(codec);
  sound = av_frame_alloc();
  if (!aac || !sound) { aac_close(); return AVERROR(ENOMEM); }
  aac->thread_count = 1;
  aac->thread_type = 0;
  aac->extradata = av_mallocz(size + AV_INPUT_BUFFER_PADDING_SIZE);
  if (!aac->extradata) { aac_close(); return AVERROR(ENOMEM); }
  memcpy(aac->extradata, extra, size);
  aac->extradata_size = size;
  const int status = avcodec_open2(aac, codec, NULL);
  if (status < 0) aac_close();
  return status;
}

int aac_send(uint8_t *data, int length) {
  if (!aac || !data || length <= 0 || length > 16384) return AVERROR(EINVAL);
  AVPacket packet = {0};
  packet.data = data;
  packet.size = length;
  return avcodec_send_packet(aac, &packet);
}

int aac_flush(void) {
  return aac ? avcodec_send_packet(aac, NULL) : AVERROR(EINVAL);
}

int aac_receive(void) {
  if (!aac || !sound) return AVERROR(EINVAL);
  const int status = avcodec_receive_frame(aac, sound);
  if (status == AVERROR(EAGAIN)) return 1;
  if (status == AVERROR_EOF) return 2;
  if (status < 0) return status;
  if (sound->format != AV_SAMPLE_FMT_FLTP || sound->nb_samples < 1 ||
    sound->nb_samples > 8192 || sound->ch_layout.nb_channels < 1 ||
    sound->ch_layout.nb_channels > 2 || sound->sample_rate < 8000 ||
    sound->sample_rate > 48000 || !sound->extended_data) return AVERROR_INVALIDDATA;
  return 0;
}

int aac_channels(void) { return sound->ch_layout.nb_channels; }
int aac_rate(void) { return sound->sample_rate; }
int aac_samples(void) { return sound->nb_samples; }
const uint8_t *aac_pcm(int i) {
  return i >= 0 && i < sound->ch_layout.nb_channels ? sound->extended_data[i] : NULL;
}

/* Flatten trusted decoder planes into the caller's reusable I420 arena. */
int clip_copy_i420(uint8_t *dst, int capacity) {
  if (!picture || !dst || picture->format != AV_PIX_FMT_YUV420P) return AVERROR(EINVAL);
  const int width = picture->width, height = picture->height;
  if (width < 2 || height < 2 || width > 1080 || height > 1920 ||
      (width & 1) || (height & 1) || capacity < width * height * 3 / 2)
    return AVERROR(EINVAL);
  for (int plane = 0; plane < 3; plane++) {
    const int w = width >> (plane != 0), h = height >> (plane != 0);
    const int stride = picture->linesize[plane];
    if (!picture->data[plane] || stride < w) return AVERROR(EINVAL);
    if (stride == w) {
      memcpy(dst, picture->data[plane], w * h);
      dst += w * h;
    } else for (int line = 0; line < h; line++, dst += w) {
      memcpy(dst, picture->data[plane] + line * stride, w);
    }
  }
  return 0;
}

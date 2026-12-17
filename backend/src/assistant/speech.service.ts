import { BadGatewayException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const VOICES = [
  { id: 'Kore', name: 'Kore', quality: 'Rõ, chắc giọng' },
  { id: 'Aoede', name: 'Aoede', quality: 'Nhẹ nhàng' },
  { id: 'Leda', name: 'Leda', quality: 'Trẻ trung' },
  { id: 'Puck', name: 'Puck', quality: 'Tươi vui' },
  { id: 'Charon', name: 'Charon', quality: 'Truyền đạt rõ' },
  { id: 'Sulafat', name: 'Sulafat', quality: 'Ấm áp' },
];

@Injectable()
export class SpeechService {
  private readonly logger = new Logger(SpeechService.name);

  constructor(private readonly config: ConfigService) {}

  status() {
    return {
      configured: Boolean(this.config.get<string>('GEMINI_API_KEY')?.trim()),
      voices: VOICES,
    };
  }

  async synthesize(text: string, voice: string): Promise<Buffer> {
    const apiKey = this.config.get<string>('GEMINI_API_KEY')?.trim();
    if (!apiKey) throw new ServiceUnavailableException('Gemini API chưa được cấu hình.');
    if (!VOICES.some((item) => item.id === voice)) throw new BadGatewayException('Giọng đọc không được hỗ trợ.');

    const model = this.config.get<string>('GEMINI_TTS_MODEL')?.trim() || 'gemini-3.8-flash-lite-tts';
    try {
      const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          model,
          input: [{
            type: 'user_input',
            content: [{
              type: 'text',
              text,
              annotations: [{
                type: 'speech_metadata',
                style: 'Speak in natural Vietnamese (Vietnam). Sound warm, friendly, and clear like a helpful livestream product host. Use a relaxed conversational pace, restrained enthusiasm, and natural pauses. Pronounce Vietnamese tones and prices clearly. Do not add words; read the transcript verbatim.',
              }],
            }],
          }],
          response_format: { type: 'audio' },
          generation_config: { speech_config: [{ voice }] },
        }),
        signal: AbortSignal.timeout(45000),
      });
      if (!response.ok) {
        const providerError = await response.json().catch(() => ({})) as { error?: { status?: string } };
        const providerStatus = providerError.error?.status || 'unknown';
        this.logger.warn(`Gemini TTS failed: HTTP ${response.status}, status=${providerStatus}`);
        const reason = response.status === 429
          ? 'Gemini TTS đã chạm quota miễn phí; chờ quota đặt lại rồi thử lại.'
          : response.status === 403
            ? 'Google từ chối quyền dùng Gemini TTS cho project/key này; kiểm tra Free Tier và xác minh tài khoản Google AI Studio.'
            : response.status === 400
              ? 'Gemini từ chối cấu hình/yêu cầu TTS; kiểm tra model TTS đang bật cho project.'
              : `Gemini TTS lỗi HTTP ${response.status} (${providerStatus}).`;
        throw new BadGatewayException(`${reason} Bản nháp vẫn có thể đọc trực tiếp.`);
      }
      const payload = await response.json() as {
        steps?: Array<{ type?: string; content?: Array<{ type?: string; data?: string }> }>;
      };
      const audioData = payload.steps
        ?.filter((step) => step.type === 'model_output')
        .flatMap((step) => step.content || [])
        .find((part) => part.type === 'audio' && part.data)?.data;
      if (!audioData) throw new BadGatewayException('Gemini không trả về audio có thể phát.');
      return Buffer.from(audioData, 'base64');
    } catch (error) {
      if (error instanceof BadGatewayException || error instanceof ServiceUnavailableException) throw error;
      this.logger.warn(`Gemini TTS unavailable: ${error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'network_or_response_error'}`);
      throw new BadGatewayException('Không kết nối được dịch vụ tạo giọng. Bạn có thể thử lại hoặc đọc câu trả lời trực tiếp.');
    }
  }
}

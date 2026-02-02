import { GoogleGenAI, Modality } from "@google/genai";

// Helper: Convert PCM data to WAV file format
function pcmToWav(pcmData: Uint8Array, sampleRate: number = 24000): ArrayBuffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const wavHeaderSize = 44;
  
  const buffer = new ArrayBuffer(wavHeaderSize + pcmData.length);
  const view = new DataView(buffer);

  const writeString = (offset: number, string: string) => {
    for (let i = 0; i < string.length; i++) {
      view.setUint8(offset + i, string.charCodeAt(i));
    }
  };

  // RIFF chunk descriptor
  writeString(0, 'RIFF');
  view.setUint32(4, 36 + pcmData.length, true); // ChunkSize
  writeString(8, 'WAVE');

  // fmt sub-chunk
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // Subchunk1Size (16 for PCM)
  view.setUint16(20, 1, true); // AudioFormat (1 = PCM)
  view.setUint16(22, numChannels, true); // NumChannels
  view.setUint32(24, sampleRate, true); // SampleRate
  view.setUint32(28, byteRate, true); // ByteRate
  view.setUint16(32, blockAlign, true); // BlockAlign
  view.setUint16(34, bitsPerSample, true); // BitsPerSample

  // data sub-chunk
  writeString(36, 'data');
  view.setUint32(40, pcmData.length, true); // Subchunk2Size

  // Copy PCM data
  const wavBytes = new Uint8Array(buffer);
  wavBytes.set(pcmData, 44);

  return buffer;
}

// Helper to decode base64 string to Uint8Array
function base64ToBytes(base64: string): Uint8Array {
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

// Convert ArrayBuffer to Base64 Data URI safely
function arrayBufferToDataUri(buffer: ArrayBuffer): Promise<string> {
  return new Promise((resolve, reject) => {
    const blob = new Blob([buffer], { type: 'audio/wav' });
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      resolve(result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

// Safe check for API Key existence
export const hasApiKey = (): boolean => {
  try {
    return !!process.env.API_KEY;
  } catch (e) {
    return false;
  }
};

/**
 * Fetches TTS audio from Gemini and returns a Base64 Data URI string (audio/wav).
 * Does NOT play the audio.
 */
export const fetchGeminiAudioData = async (text: string): Promise<string> => {
  try {
    let apiKey: string | undefined;
    try {
        apiKey = process.env.API_KEY;
    } catch(e) {
        // ignore
    }

    if (!apiKey) {
      throw new Error("API Key is missing.");
    }

    const ai = new GoogleGenAI({ apiKey });
    
    // Retry logic
    const generateWithRetry = async (attempts = 2) => {
      let lastError: any;
      for (let i = 0; i < attempts; i++) {
        try {
          const apiCall = ai.models.generateContent({
            model: "gemini-2.5-flash-preview-tts",
            contents: [{ parts: [{ text: text }] }],
            config: {
              responseModalities: [Modality.AUDIO], 
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: 'Kore' }, 
                },
              },
            },
          });

          // 15s timeout
          const timeout = new Promise<never>((_, reject) => 
            setTimeout(() => reject(new Error("API timeout (15s)")), 15000)
          );

          return await Promise.race([apiCall, timeout]);
        } catch (e: any) {
          // Detect Quota Exceeded (429) or other fatal client errors
          // e.message can be an object or string depending on where it failed
          const msg = (typeof e === 'string' ? e : e?.message || JSON.stringify(e)).toLowerCase();
          
          const isQuota = 
            e?.status === 429 || 
            e?.error?.code === 429 || 
            msg.includes('429') || 
            msg.includes('quota') || 
            msg.includes('exceeded') ||
            msg.includes('resource_exhausted');
            
          if (isQuota) {
            throw new Error("QuotaExceeded");
          }
          
          console.warn(`TTS attempt ${i + 1} failed:`, e);
          lastError = e;
          
          if (msg.includes("api key")) throw e;
          
          if (i === attempts - 1) throw e;
          await new Promise(r => setTimeout(r, 500));
        }
      }
      throw lastError || new Error("Retry failed");
    };

    const response: any = await generateWithRetry();
    const candidate = response.candidates?.[0];

    if (!candidate) {
      throw new Error("Gemini API returned no candidates.");
    }

    const base64Audio = candidate.content?.parts?.[0]?.inlineData?.data;

    if (!base64Audio) {
      // Check for refusal text
      const textPart = candidate.content?.parts?.[0]?.text;
      if (textPart) {
        throw new Error(`Model returned text instead of audio: "${textPart.substring(0, 50)}..."`);
      }
      
      // Handle known finish reasons that imply refusal
      const reason = candidate.finishReason;
      if (reason === 'OTHER' || reason === 'SAFETY' || reason === 'RECITATION' || reason === 'BLOCKLIST') {
         throw new Error(`FinishReason: ${reason}`);
      }

      throw new Error(`No audio data found. FinishReason: ${reason}`);
    }

    const pcmBytes = base64ToBytes(base64Audio);
    if (pcmBytes.length === 0) {
      throw new Error("Received empty audio buffer");
    }

    const wavBuffer = pcmToWav(pcmBytes, 24000); 
    const dataUri = await arrayBufferToDataUri(wavBuffer);
    
    return dataUri;

  } catch (error: any) {
    // Check for expected operational errors (Quota, Safety Refusal, Timeout etc.)
    const msg = (error.message || '').toString();
    const isExpected = 
        msg === "QuotaExceeded" || 
        msg.includes("FinishReason") || 
        msg.includes("Model returned text") ||
        msg.includes("timeout"); // Treat timeout as an expected fallback trigger

    if (isExpected) {
        // Just throw, do not log as a system error
        throw error;
    }

    // Only log unexpected internal errors
    console.error("Gemini TTS internal error:", error);
    throw error;
  }
};
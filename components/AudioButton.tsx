import React, { useState, useRef, useEffect } from 'react';
import { fetchGeminiAudioData } from '../services/ttsService';

interface AudioButtonProps {
  text: string;
  autoPlay?: boolean;
}

type AudioState = 'idle' | 'loading' | 'playing' | 'ready';

// Short silent WAV
const SILENT_WAV = "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

// Singleton AudioContext
let sharedAudioContext: AudioContext | null = null;

const getAudioContext = () => {
  if (typeof window === 'undefined') return null;
  if (!sharedAudioContext) {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    if (Ctx) {
      sharedAudioContext = new Ctx();
    }
  }
  return sharedAudioContext;
};

// Helper: Convert Data URI to ArrayBuffer synchronously
const dataUriToArrayBuffer = (dataUri: string): ArrayBuffer => {
  try {
    const base64 = dataUri.split(',')[1];
    const binaryString = window.atob(base64);
    const len = binaryString.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    return bytes.buffer;
  } catch (e) {
    console.error("Failed to convert Data URI", e);
    throw new Error("Invalid audio data format");
  }
};

const AudioButton: React.FC<AudioButtonProps> = ({ text, autoPlay = false }) => {
  const [status, setStatus] = useState<AudioState>('idle');
  const audioDataRef = useRef<string | null>(null);
  
  // Ref for the silent audio element that keeps the session active
  const sessionKeeperRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      stopSessionKeeper();
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    if (autoPlay && status === 'idle') {
      const runAutoPlay = async () => {
        if (mounted) await handlePlayClick(false);
      };
      runAutoPlay();
    }
    return () => { mounted = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  // === HYBRID STRATEGY: FORCE "PLAYBACK" SESSION ===
  // By playing a looping silent HTML5 audio, we force iOS/WebViews 
  // to treat this session as "Media Playback", which bypasses the Silent Switch.
  const startSessionKeeper = () => {
    try {
      if (!sessionKeeperRef.current) {
        const audio = new Audio();
        audio.src = SILENT_WAV;
        audio.loop = true; // Loop to keep session open indefinitely until we stop it
        (audio as any).playsInline = true;
        sessionKeeperRef.current = audio;
      }
      // Promise catch needed for autoplay policies
      sessionKeeperRef.current.play().catch(e => console.warn("Session keeper blocked", e));
    } catch (e) {
      console.warn("Failed to start session keeper", e);
    }
  };

  const stopSessionKeeper = () => {
    if (sessionKeeperRef.current) {
      sessionKeeperRef.current.pause();
      sessionKeeperRef.current.currentTime = 0;
      // Do not nullify, reuse the element
    }
  };

  const playViaWebAudio = async (dataUri: string): Promise<void> => {
    const ctx = getAudioContext();
    if (!ctx) throw new Error("Web Audio API not supported");

    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    try {
      const arrayBuffer = dataUriToArrayBuffer(dataUri);
      const audioBuffer = await ctx.decodeAudioData(arrayBuffer);

      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(ctx.destination);
      
      return new Promise((resolve, reject) => {
        source.onended = () => {
          setStatus('idle');
          stopSessionKeeper(); // Cleanup
          resolve();
        };
        try {
            source.start(0);
            setStatus('playing');
        } catch(e) {
            reject(e);
        }
      });
    } catch (e) {
      console.warn("Web Audio API playback failed:", e);
      throw e;
    }
  };

  const playViaHtmlAudio = async (src: string): Promise<void> => {
    // Note: We DO NOT stop the session keeper here.
    // We let the session keeper run in the background to ensure THIS audio
    // is treated as "Media" and bypasses the mute switch.
    
    return new Promise((resolve, reject) => {
      const audio = new Audio();
      audio.src = src;
      (audio as any).playsInline = true; 
      
      audio.onended = () => {
        setStatus('idle');
        stopSessionKeeper(); // Cleanup
        resolve();
      };
      audio.onerror = (e) => {
        setStatus('idle');
        stopSessionKeeper();
        reject(e);
      };

      const playPromise = audio.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => setStatus('playing'))
          .catch((e) => {
             stopSessionKeeper();
             reject(e);
          });
      } else {
        setStatus('playing');
      }
    });
  };

  const playGoogleFallback = async () => {
    try {
        const url = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(text)}&tl=th&client=tw-ob`;
        await playViaHtmlAudio(url);
    } catch (e) {
        stopSessionKeeper();
        throw new Error("Google TTS failed");
    }
  };

  const playNativeFallback = () => {
    // Native TTS usually respects system volume settings and doesn't need the keeper as much,
    // but keeping it doesn't hurt.
    if (typeof window === 'undefined' || !window.speechSynthesis) {
        stopSessionKeeper();
        setStatus('idle');
        return;
    }
    
    try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = 'th-TH'; 
        utterance.rate = 0.9;
        utterance.onstart = () => setStatus('playing');
        utterance.onend = () => {
            setStatus('idle');
            stopSessionKeeper();
        };
        utterance.onerror = () => {
            setStatus('idle');
            stopSessionKeeper();
        };
        window.speechSynthesis.speak(utterance);
        
        // Safety timeout
        setTimeout(() => {
            if (status === 'playing') {
                setStatus('idle');
                stopSessionKeeper();
            }
        }, 4000);
    } catch (e) {
        stopSessionKeeper();
        setStatus('idle');
    }
  };

  const handlePlayClick = async (isUserInteraction: boolean) => {
    if (status === 'playing' || status === 'loading') return;

    // === CRITICAL: FORCE AUDIO SESSION ===
    if (isUserInteraction) {
        // 1. Resume Web Audio Context
        const ctx = getAudioContext();
        if (ctx && ctx.state === 'suspended') {
            await ctx.resume().catch(() => {});
        }
        // 2. Start the Session Keeper (Silent Looping Audio)
        // This makes the browser think we are playing media, unlocking the volume.
        startSessionKeeper();
    }

    // A. Cached Audio
    if (audioDataRef.current) {
      try {
        await playViaWebAudio(audioDataRef.current);
      } catch (e) {
        // If WebAudio fails, fallback to HTML5 but keep session keeper running
        try { await playViaHtmlAudio(audioDataRef.current); } 
        catch (e2) {
             try { await playGoogleFallback(); } 
             catch (err) { playNativeFallback(); }
        }
      }
      return;
    }

    // B. Fetch New Audio
    try {
      setStatus('loading');
      
      const dataUri = await fetchGeminiAudioData(text);
      audioDataRef.current = dataUri;

      await playViaWebAudio(dataUri);

    } catch (error: any) {
      console.warn("Gemini TTS Error:", error.message);
      
      // Do not stop session keeper yet, pass it to fallback
      try {
        await playGoogleFallback();
      } catch (googleError) {
        playNativeFallback();
      }
    }
  };

  return (
    <button
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation(); 
        handlePlayClick(true);
      }}
      disabled={status === 'loading' || status === 'playing'}
      type="button" 
      className={`
        flex items-center justify-center gap-2 px-6 py-4 rounded-full text-white font-medium shadow-lg transition-all transform active:scale-95
        ${status === 'loading' ? 'bg-indigo-400 cursor-wait' : 
          status === 'playing' ? 'bg-green-500 cursor-default' :
          status === 'ready' ? 'bg-amber-500 hover:bg-amber-600 animate-pulse' : 
          'bg-indigo-600 hover:bg-indigo-700 hover:shadow-xl'}
      `}
    >
      {status === 'loading' ? (
        <span className="flex space-x-1">
          <span className="w-1 h-4 bg-white animate-[bounce_1s_infinite_0ms]"></span>
          <span className="w-1 h-4 bg-white animate-[bounce_1s_infinite_200ms]"></span>
          <span className="w-1 h-4 bg-white animate-[bounce_1s_infinite_400ms]"></span>
        </span>
      ) : status === 'playing' ? (
        <>
           <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-6 h-6 animate-pulse">
            <path d="M13.5 4.06c0-1.336-1.616-2.005-2.56-1.06l-4.5 4.5H4.508c-1.141 0-2.318.664-2.66 1.905A9.76 9.76 0 001.5 12c0 .898.121 1.768.35 2.595.341 1.24 1.518 1.905 2.659 1.905h1.93l4.5 4.5c.945.945 2.561.276 2.561-1.06V4.06zM18.584 5.106a.75.75 0 011.06 0c3.808 3.807 3.808 9.98 0 13.788a.75.75 0 11-1.06-1.06 2.75 2.75 0 000-3.892.75.75 0 011.06-1.06 4.25 4.25 0 010 6.014.75.75 0 01-1.06-1.06 2.75 2.75 0 000-3.892.75.75 0 010-1.06z" />
          </svg>
          <span>재생 중...</span>
        </>
      ) : status === 'ready' ? (
        <>
           <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-6 h-6">
            <path fillRule="evenodd" d="M4.5 5.653c0-1.426 1.529-2.33 2.779-1.643l11.54 6.348c1.295.712 1.295 2.573 0 3.285L7.28 19.991c-1.25.687-2.779-.217-2.779-1.643V5.653z" clipRule="evenodd" />
          </svg>
           <span>재생 (준비됨)</span>
        </>
      ) : (
        <>
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-6 h-6">
            <path d="M13.5 4.06c0-1.336-1.616-2.005-2.56-1.06l-4.5 4.5H4.508c-1.141 0-2.318.664-2.66 1.905A9.76 9.76 0 001.5 12c0 .898.121 1.768.35 2.595.341 1.24 1.518 1.905 2.659 1.905h1.93l4.5 4.5c.945.945 2.561.276 2.561-1.06V4.06zM18.584 5.106a.75.75 0 011.06 0c3.808 3.807 3.808 9.98 0 13.788a.75.75 0 11-1.06-1.06 2.75 2.75 0 000-3.892.75.75 0 011.06-1.06 4.25 4.25 0 010 6.014.75.75 0 01-1.06-1.06 2.75 2.75 0 000-3.892.75.75 0 010-1.06z" />
            <path d="M16.463 8.288a.75.75 0 011.06 0 2.75 2.75 0 010 3.892.75.75 0 01-1.06-1.06 1.25 1.25 0 000-1.772.75.75 0 010-1.06z" />
          </svg>
          <span>듣기</span>
        </>
      )}
    </button>
  );
};

export default AudioButton;
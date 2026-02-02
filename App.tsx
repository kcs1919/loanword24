import React, { useState, useRef, useEffect } from 'react';
import { QUESTIONS } from './constants';
import { QuizState, QuizResult } from './types';
import AudioButton from './components/AudioButton';
// Removed unlockAudioContext import

const App: React.FC = () => {
  const [state, setState] = useState<QuizState>({
    status: 'start',
    currentIndex: 0,
    score: 0,
    history: [],
  });
  
  const [userInput, setUserInput] = useState('');
  const [feedback, setFeedback] = useState<'none' | 'correct' | 'incorrect'>('none');
  const [shake, setShake] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const currentQuestion = QUESTIONS[state.currentIndex];

  const startGame = async () => {
    setState({
      status: 'playing',
      currentIndex: 0,
      score: 0,
      history: [],
    });
    setFeedback('none');
    setUserInput('');
  };

  const cleanText = (text: string) => text.trim().replace(/\s+/g, '').toLowerCase();

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!userInput.trim()) return;

    const cleanedInput = cleanText(userInput);
    const validAnswers = currentQuestion.answers.map(cleanText);
    
    const isCorrect = validAnswers.includes(cleanedInput);

    // Save result
    const result: QuizResult = {
      questionId: currentQuestion.id,
      thai: currentQuestion.thai,
      userAnswer: userInput,
      correctAnswers: currentQuestion.answers,
      isCorrect: isCorrect,
    };

    if (isCorrect) {
      setFeedback('correct');
      setTimeout(() => {
        nextQuestion(true, result);
      }, 1000);
    } else {
      setShake(true);
      setFeedback('incorrect');
      setTimeout(() => setShake(false), 500);
    }
  };

  const handleSkip = () => {
    const result: QuizResult = {
      questionId: currentQuestion.id,
      thai: currentQuestion.thai,
      userAnswer: "건너뜀",
      correctAnswers: currentQuestion.answers,
      isCorrect: false,
    };
    nextQuestion(false, result);
  };

  const nextQuestion = (wasCorrect: boolean, result: QuizResult) => {
    const nextIndex = state.currentIndex + 1;
    const isFinished = nextIndex >= QUESTIONS.length;

    setState(prev => ({
      ...prev,
      status: isFinished ? 'finished' : 'playing',
      currentIndex: isFinished ? prev.currentIndex : nextIndex,
      score: wasCorrect ? prev.score + 1 : prev.score,
      history: [...prev.history, result],
    }));

    setFeedback('none');
    setUserInput('');
    if (!isFinished) {
      setTimeout(() => inputRef.current?.focus(), 100);
    }
  };

  useEffect(() => {
    if (state.status === 'playing' && inputRef.current) {
      inputRef.current.focus();
    }
  }, [state.status, state.currentIndex]);

  if (state.status === 'start') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-gradient-to-br from-indigo-500 to-purple-600">
        <div className="bg-white p-8 rounded-2xl shadow-2xl max-w-md w-full text-center">
          <h1 className="text-3xl font-bold mb-2 text-indigo-900">태국어 듣기 평가</h1>
          <p className="text-slate-600 mb-8">
            단어를 듣고 한국어 뜻을 입력하세요.<br/>
            총 {QUESTIONS.length}문제가 준비되어 있습니다.
          </p>
          <div className="space-y-4">
            <button 
              onClick={startGame}
              className="w-full bg-indigo-600 text-white font-bold py-3 px-6 rounded-lg hover:bg-indigo-700 transition duration-200 transform hover:scale-[1.02]"
            >
              시작하기
            </button>
            <div className="text-xs text-slate-400">
              * 소리를 켜주세요 (Gemini AI Voice)
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (state.status === 'finished') {
    const percentage = Math.round((state.score / QUESTIONS.length) * 100);
    
    return (
      <div className="min-h-screen bg-slate-50 p-4 md:p-8">
        <div className="max-w-2xl mx-auto bg-white rounded-2xl shadow-xl overflow-hidden">
          <div className="bg-indigo-600 p-8 text-center text-white">
            <h2 className="text-2xl font-bold mb-2">결과 확인</h2>
            <div className="text-6xl font-black mb-2">{state.score} / {QUESTIONS.length}</div>
            <div className="text-indigo-200 font-medium">정답률: {percentage}%</div>
          </div>
          
          <div className="p-6">
            <h3 className="text-lg font-bold text-slate-800 mb-4 border-b pb-2">상세 결과</h3>
            <div className="space-y-4">
              {state.history.map((item, idx) => (
                <div key={idx} className={`p-4 rounded-lg flex items-start gap-4 ${item.isCorrect ? 'bg-green-50' : 'bg-red-50'}`}>
                  <div className={`mt-1 flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-white text-xs ${item.isCorrect ? 'bg-green-500' : 'bg-red-500'}`}>
                    {item.isCorrect ? 'O' : 'X'}
                  </div>
                  <div className="flex-1">
                    <div className="flex justify-between items-center mb-1">
                      <span className="font-thai text-xl font-bold text-slate-700">{item.thai}</span>
                      <AudioButton text={item.thai} />
                    </div>
                    <div className="text-sm">
                      <span className="text-slate-500">내 답: </span>
                      <span className={`font-medium ${item.isCorrect ? 'text-green-700' : 'text-red-600 line-through'}`}>
                        {item.userAnswer}
                      </span>
                    </div>
                    {!item.isCorrect && (
                      <div className="text-sm mt-1">
                        <span className="text-slate-500">정답: </span>
                        <span className="font-bold text-indigo-700">{item.correctAnswers.join(', ')}</span>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
            
            <div className="mt-8 text-center">
              <button 
                onClick={startGame}
                className="bg-slate-800 text-white font-bold py-3 px-8 rounded-lg hover:bg-slate-900 transition duration-200"
              >
                다시 풀기
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col items-center py-10 px-4">
      {/* Header / Progress */}
      <div className="w-full max-w-md mb-6">
        <div className="flex justify-between items-end mb-2">
          <span className="text-2xl font-bold text-slate-700">Q{currentQuestion.id}</span>
          <span className="text-sm font-medium text-slate-500">{state.currentIndex + 1} / {QUESTIONS.length}</span>
        </div>
        <div className="h-2 w-full bg-slate-200 rounded-full overflow-hidden">
          <div 
            className="h-full bg-indigo-500 transition-all duration-300 ease-out"
            style={{ width: `${((state.currentIndex) / QUESTIONS.length) * 100}%` }}
          ></div>
        </div>
      </div>

      {/* Card */}
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl overflow-hidden p-8 flex flex-col items-center">
        
        <div className="mb-8 w-full flex flex-col items-center">
          <div className="mb-6">
            <AudioButton text={currentQuestion.thai} autoPlay={false} />
          </div>
          
          <div className="text-center">
            <p className="text-sm text-slate-400 mb-2">THAI WORD</p>
            <h2 className="text-4xl font-thai font-bold text-slate-800 mb-2">{currentQuestion.thai}</h2>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="w-full space-y-4">
          <div className={`relative transition-transform ${shake ? 'animate-[shake_0.5s_ease-in-out]' : ''}`}>
            <input
              ref={inputRef}
              type="text"
              value={userInput}
              onChange={(e) => setUserInput(e.target.value)}
              placeholder="한글 뜻을 입력하세요"
              disabled={feedback === 'correct'}
              className={`
                w-full text-center text-xl p-4 border-2 rounded-xl outline-none transition-colors
                ${feedback === 'correct' ? 'border-green-500 bg-green-50 text-green-800' : 
                  feedback === 'incorrect' ? 'border-red-400 bg-red-50' : 'border-slate-200 focus:border-indigo-500'}
              `}
            />
            {feedback === 'correct' && (
              <div className="absolute right-4 top-1/2 -translate-y-1/2 text-green-600">
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-6 h-6">
                  <path fillRule="evenodd" d="M2.25 12c0-5.385 4.365-9.75 9.75-9.75s9.75 4.365 9.75 9.75-4.365 9.75-9.75 9.75S2.25 17.385 2.25 12zm13.36-1.814a.75.75 0 10-1.22-.872l-3.236 4.53L9.53 12.22a.75.75 0 00-1.06 1.06l2.25 2.25a.75.75 0 001.14-.094l3.75-5.25z" clipRule="evenodd" />
                </svg>
              </div>
            )}
          </div>

          {feedback === 'incorrect' && (
             <div className="text-center text-red-500 text-sm font-medium">
                오답입니다. 다시 시도하거나 건너뛰세요.
             </div>
          )}

          <div className="flex gap-3 pt-4">
             {feedback !== 'correct' && (
                <>
                  <button 
                    type="button"
                    onClick={handleSkip}
                    className="flex-1 py-3 px-4 rounded-lg border border-slate-300 text-slate-500 hover:bg-slate-50 font-medium transition"
                  >
                    모름 (건너뛰기)
                  </button>
                  <button 
                    type="submit"
                    className="flex-1 py-3 px-4 rounded-lg bg-indigo-600 text-white font-bold hover:bg-indigo-700 shadow-lg transition transform active:scale-95"
                  >
                    제출
                  </button>
                </>
             )}
          </div>
        </form>
      </div>

      <div className="mt-8 text-slate-400 text-xs">
        Powered by Gemini 2.5 TTS
      </div>
    </div>
  );
};

export default App;
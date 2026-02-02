export interface Question {
  id: number;
  thai: string;
  answers: string[];
}

export interface QuizState {
  status: 'start' | 'playing' | 'finished';
  currentIndex: number;
  score: number;
  history: QuizResult[];
}

export interface QuizResult {
  questionId: number;
  thai: string;
  userAnswer: string;
  correctAnswers: string[];
  isCorrect: boolean;
}
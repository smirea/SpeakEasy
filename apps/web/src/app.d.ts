declare global {
  namespace App {
    interface Error {
      status?: number;
      message: string;
      name?: string;
      stack?: string;
      cause?: string;
      url?: string;
      eventId?: string;
    }
  }
}

export {};

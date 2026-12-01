export {};

declare global {
  namespace Express {
    interface Request {
      admin?: { id: string; email: string; role: string; displayName: string; avatarUrl: string; twoFactorEnabled: boolean };
      sessionId?: string;
      csrfToken?: string;
    }
  }
}

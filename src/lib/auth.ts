import crypto from "crypto";
import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { getServerSession } from "next-auth";

function safeCompare(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a).digest();
  const hashB = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export const authOptions: NextAuthOptions = {
  providers: [
    CredentialsProvider({
      name: "Credenciais",
      credentials: {
        email: { label: "E-mail", type: "email" },
        password: { label: "Senha", type: "password" },
      },
      async authorize(credentials) {
        const ownerEmail = process.env.OWNER_EMAIL?.trim();
        const ownerPassword = process.env.OWNER_PASSWORD;

        if (!ownerEmail || !ownerPassword) {
          console.error(
            "[Auth] OWNER_EMAIL ou OWNER_PASSWORD não configurados no .env.local"
          );
          return null;
        }

        const inputEmail = credentials?.email?.trim() ?? "";
        const inputPassword = credentials?.password ?? "";

        if (!inputEmail || !inputPassword) {
          return null;
        }

        const emailMatches = safeCompare(
          inputEmail.toLowerCase(),
          ownerEmail.toLowerCase()
        );
        const passwordMatches = safeCompare(inputPassword, ownerPassword);

        if (!emailMatches || !passwordMatches) {
          return null;
        }

        return {
          id: "owner",
          email: ownerEmail,
          name: "Criador GrepWord",
        };
      },
    }),
  ],
  session: {
    strategy: "jwt",
    maxAge: 30 * 24 * 60 * 60, // 30 dias
  },
  pages: {
    signIn: "/login",
  },
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.email = user.email;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.email) {
        session.user.email = token.email;
      }
      return session;
    },
  },
  secret: process.env.NEXTAUTH_SECRET,
};

export async function requireAuth() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return null;
  }
  return session;
}

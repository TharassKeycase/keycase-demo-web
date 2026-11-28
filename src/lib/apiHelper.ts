import { NextApiRequest, NextApiResponse } from 'next';
import { jwtVerify, errors as joseErrors } from 'jose';


import prisma from './prisma';
import { getToken } from 'next-auth/jwt';
import { User } from '@prisma/client';
import { ValidationError } from './errors';
import { AuthenticatedRequest } from './authMiddleware';

export async function getUserByUsername(username: string) {
  return await prisma.user.findFirst({
    where: { username, archived: false },
    include: {
      role: true,
    },
  });
}

export async function getUserByUsernameOrEmail(usernameOrEmail: string) {
  return await prisma.user.findFirst({
    where: {
      OR: [
        { username: usernameOrEmail },
        { email: usernameOrEmail },
      ],
      archived: false,
    },
  });
}

export async function getUserById(userId: number) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
  });
  
  // Return null if user is archived
  if (user && user.archived) {
    return null;
  }
  
  return user;
}

export async function getUserByToken(req: NextApiRequest): Promise<User> {
  const secret = process.env.NEXTAUTH_SECRET || "";
  // Try to get token from next-auth (for pages)
  const tokenVal = await getToken({ req, secret });

  if (tokenVal) {

    return {
      ...tokenVal,
      id: Number(tokenVal.id),
    } as User;
  }

  // Fallback: get token from the Authorization header (for API calls)
  const authHeader = req.headers.authorization;
  if (authHeader) {
    const token = authHeader.split(" ")[1];

    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), {
      algorithms: ['HS256'],
    });
    return payload as unknown as User;

  }

  throw new Error("Authentication error");
}


export function authenticateJWT(handler: (req: AuthenticatedRequest, res: NextApiResponse) => Promise<void>) {
  return async (req: AuthenticatedRequest, res: NextApiResponse) => {
    try {
      const user = await getUserByToken(req);
      if (!user) {
        return res.status(401).json({ message: 'Authentication error' });
      }
      (req as any).user = user;

      const result = await handler(req, res);
      return result;

    } catch (error) {
      if (
        error instanceof ValidationError
      ) {
        return res.status(error.statusCode).json({ error: error.message });
      } else if (
        error instanceof joseErrors.JOSEError
      ) {
        return res.status(401).json({ error: 'Invalid or expired token' });
      }
      else {
        console.error("Unexpected error in authenticateJWT:", error);
        return res.status(500).json({ error: 'Technical error' });
      }

    }
  };
}

export function requireRole(roles: string[]) {
  return function (handler: (req: AuthenticatedRequest, res: NextApiResponse) => Promise<void>) {
    return authenticateJWT(async (req: AuthenticatedRequest, res: NextApiResponse) => {
      const userWithRole = req.user.role;
      if (!userWithRole ) {
        return res.status(403).json({ error: 'Access denied: No role assigned' });
      }

      const userRole = userWithRole.toLowerCase();
      const hasPermission = roles.some(role => role.toLowerCase() === userRole);

      if (!hasPermission) {
        return res.status(403).json({
          error: `Access denied: Required role(s): ${roles.join(', ')}. Your role: ${userWithRole}`
        });
      }

      // req.user (set by authenticateJWT) already holds the full user info.
      // Errors thrown by the handler propagate to authenticateJWT, which maps
      // ValidationError to its proper status code.
      return await handler(req, res);
    });
  };
}

// Specific permission middleware functions based on frontend logic
export function requireEdit() {
  return requireRole(['admin', 'manager']);
}

export function requireDelete() {
  return requireRole(['admin', 'manager']);
}

export function requireAdmin() {
  return requireRole(['admin']);
}

export function requireView() {
  return requireRole(['admin', 'manager', 'user', 'viewer']);
}

// Helper functions to check permissions (similar to frontend useAuth)
export function checkCanEdit(userRole: string): boolean {
  const role = userRole.toLowerCase();
  return role === 'admin' || role === 'manager';
}

export function checkCanDelete(userRole: string): boolean {
  const role = userRole.toLowerCase();
  return role === 'admin' || role === 'manager';
}

export function checkIsAdmin(userRole: string): boolean {
  return userRole.toLowerCase() === 'admin';
}


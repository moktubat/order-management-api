import type { Server as HttpServer } from 'http';
import { Server, type Socket } from 'socket.io';
import { allowedOrigins } from '../config/env';
import { ApiError } from '../utils/ApiError';
import { extractBearerToken, verifyToken } from '../utils/jwt';

let io: Server | null = null;

export const getIO = (): Server => {
  if (!io) {
    throw ApiError.serviceUnavailable('Socket.io is not initialized');
  }
  return io;
};

/**
 * Socket.io authentication.
 *
 * The client can authenticate in any of these ways:
 *   io(url, { auth: { token } })
 *   io(`${url}?token=${jwt}`)
 *   io(url, { transportOptions: ..., extraHeaders: { Authorization: 'Bearer ...' } })
 *
 * On success the socket joins a room named after its user id, which is exactly
 * the room the order services emit to: io.to(userId).emit("orderUpdate", ...).
 */
export const initSocket = (httpServer: HttpServer): Server => {
  io = new Server(httpServer, {
    cors: { origin: allowedOrigins, credentials: true },
    // Keep the connection alive behind proxies such as Render/Railway.
    transports: ['websocket', 'polling'],
  });

  io.use((socket: Socket, next) => {
    try {
      const authToken = typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : undefined;
      const queryToken = typeof socket.handshake.query.token === 'string' ? socket.handshake.query.token : undefined;
      const headerToken = socket.handshake.headers.authorization;

      const rawToken = authToken ?? queryToken ?? headerToken;
      const token = extractBearerToken(rawToken);

      if (!token) {
        return next(new Error('Unauthorized: missing token'));
      }

      const payload = verifyToken(token);
      socket.data.userId = payload.sub;
      socket.data.role = payload.role;
      next();
    } catch {
      next(new Error('Unauthorized: invalid or expired token'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const userId = socket.data.userId as string;
    void socket.join(userId);

    socket.emit('connected', { userId, socketId: socket.id });

    // Optional helper so clients can confirm the server is alive.
    socket.on('ping:server', () => socket.emit('pong:server', { at: new Date().toISOString() }));

    socket.on('disconnect', () => {
      // Socket.io removes the socket from its rooms automatically.
    });
  });

  return io;
};

/** Emits a real-time update to every socket of one user. */
export const emitOrderUpdate = (
  userId: string,
  payload: {
    orderId: string;
    status: string;
    orderStatus?: string;
    paymentStatus?: string;
    totalAmount?: number;
    updatedAt?: Date;
  },
): void => {
  if (!io) return;
  io.to(userId).emit('orderUpdate', payload);
};

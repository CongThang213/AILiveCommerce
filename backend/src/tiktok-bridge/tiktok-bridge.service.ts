import { Injectable, OnModuleDestroy } from '@nestjs/common';

type ReaderStatus = 'disconnected' | 'connecting' | 'connected' | 'retrying';
type TikTokComment = { sequence: number; nickname: string; comment: string; receivedAt: string };

@Injectable()
export class TikTokBridgeService implements OnModuleDestroy {
  private readonly endpoint = 'ws://127.0.0.1:21213/';
  private readonly maxEvents = 100;
  private readonly maxSeenIds = 500;
  private socket: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private manuallyStopped = true;
  private status: ReaderStatus = 'disconnected';
  private lastError = '';
  private lastEventAt: string | null = null;
  private sequence = 0;
  private events: TikTokComment[] = [];
  private seenIds = new Set<string>();
  private seenOrder: string[] = [];

  onModuleDestroy() { this.disconnect(); }

  connect() {
    this.manuallyStopped = false;
    this.lastError = '';
    this.clearReconnect();
    this.openSocket();
    return this.getStatus();
  }

  disconnect() {
    this.manuallyStopped = true;
    this.clearReconnect();
    const socket = this.socket;
    this.socket = null;
    this.status = 'disconnected';
    this.lastError = '';
    if (socket && socket.readyState < WebSocket.CLOSING) socket.close(1000, 'Operator disconnected');
    return this.getStatus();
  }

  getStatus() {
    return {
      provider: 'TikFinity Desktop',
      endpoint: this.endpoint,
      status: this.status,
      lastError: this.lastError || null,
      lastEventAt: this.lastEventAt,
      latestSequence: this.sequence,
      note: 'Local WebSocket connection status only; it does not confirm that TikTok LIVE is streaming.',
    };
  }

  getEvents(afterInput: unknown) {
    const after = Number(afterInput);
    const cursor = Number.isSafeInteger(after) && after >= 0 ? after : 0;
    return {
      events: this.events.filter((event) => event.sequence > cursor),
      latestSequence: this.sequence,
    };
  }

  private openSocket() {
    if (this.manuallyStopped || (this.socket && this.socket.readyState < WebSocket.CLOSING)) return;
    this.status = 'connecting';
    this.lastError = '';
    let socket: WebSocket;
    try {
      socket = new WebSocket(this.endpoint);
    } catch {
      this.status = 'retrying';
      this.lastError = 'Không mở được kết nối TikFinity Desktop.';
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;
    socket.addEventListener('open', () => {
      if (this.socket !== socket) return;
      this.status = 'connected';
      this.lastError = '';
    });
    socket.addEventListener('message', (event) => {
      if (this.socket === socket) this.handleMessage(event.data);
    });
    socket.addEventListener('error', () => {
      if (this.socket !== socket) return;
      this.lastError = 'Chưa kết nối được. Hãy mở TikFinity Desktop trên máy này.';
    });
    socket.addEventListener('close', () => {
      if (this.socket !== socket) return;
      this.socket = null;
      if (this.manuallyStopped) {
        this.status = 'disconnected';
        return;
      }
      this.status = 'retrying';
      this.lastError = 'Kết nối bị ngắt; đang thử kết nối lại.';
      this.scheduleReconnect();
    });
  }

  private handleMessage(raw: unknown) {
    if (typeof raw !== 'string') return;
    let envelope: Record<string, any>;
    try { envelope = JSON.parse(raw) as Record<string, any>; }
    catch { return; }
    if (envelope.event !== 'chat' || !envelope.data || typeof envelope.data !== 'object') return;

    const data = envelope.data as Record<string, any>;
    const commentValue = data.comment ?? data.message;
    if (typeof commentValue !== 'string') return;
    const comment = commentValue.trim().slice(0, 1200);
    if (!comment) return;

    const candidateId = data.msgId ?? data.messageId ?? data.commentId ?? data.id;
    if (candidateId !== undefined && candidateId !== null) {
      const id = String(candidateId).slice(0, 160);
      if (this.seenIds.has(id)) return;
      this.seenIds.add(id);
      this.seenOrder.push(id);
      if (this.seenOrder.length > this.maxSeenIds) {
        const oldest = this.seenOrder.shift();
        if (oldest) this.seenIds.delete(oldest);
      }
    }

    const user = data.user && typeof data.user === 'object' ? data.user as Record<string, unknown> : {};
    const nicknameValue = data.nickname ?? user.nickname;
    const nickname = typeof nicknameValue === 'string' && nicknameValue.trim()
      ? nicknameValue.trim().slice(0, 48)
      : 'Khách TikTok';
    const event: TikTokComment = {
      sequence: ++this.sequence,
      nickname,
      comment,
      receivedAt: new Date().toISOString(),
    };
    this.lastEventAt = event.receivedAt;
    this.events.push(event);
    if (this.events.length > this.maxEvents) this.events.splice(0, this.events.length - this.maxEvents);
  }

  private scheduleReconnect() {
    if (this.manuallyStopped || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, 3000);
  }

  private clearReconnect() {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
  }
}

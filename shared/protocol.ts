/** Messages exchanged by the extension and the native host (system design, section 3). */

export const HOST_NAME = 'com.telegramtranslate.host';
export const HOST_VERSION = '1.0.0';
export const MAX_ITEMS = 10;

export type Direction = 'toPartner' | 'toOwner';
export type Priority = 'outgoing' | 'incoming';

export interface ContextMessage {
  from: 'partner' | 'owner';
  /** Tells the partners apart when the messages come from several, as in a group. Counted from 1. */
  speaker?: number;
  /** The message that the items reply to; at most one in a request. */
  repliedTo?: true;
  text: string;
}

export interface TranslationItem {
  key: string;
  text: string;
}

export interface TranslateRequest {
  id: string;
  type: 'translate';
  priority: Priority;
  direction: Direction;
  language: string;
  prompt: string;
  model: string;
  /** A group whose partners write in several languages: the prompt chooses the language of an outgoing message. */
  mixed?: true;
  context: ContextMessage[];
  items: TranslationItem[];
}

export interface StatusRequest {
  id: string;
  type: 'status';
}

/** Ends a running or waiting translation; that request is answered with CANCELLED. */
export interface CancelRequest {
  id: string;
  type: 'cancel';
  targetId: string;
}

/** A post of the contest bot; the answer is sent to the group as it is. */
export interface ContestRequest {
  id: string;
  type: 'contest';
  model: string;
  text: string;
}

export type HostRequest = TranslateRequest | StatusRequest | CancelRequest | ContestRequest;

export type ErrorCode =
  | 'HOST_UNREACHABLE'
  | 'CLAUDE_NOT_FOUND'
  | 'NOT_LOGGED_IN'
  | 'USAGE_LIMIT'
  | 'TIMEOUT'
  | 'BAD_OUTPUT'
  | 'WORKER_CRASHED'
  | 'CANCELLED'
  | 'BAD_REQUEST';

export interface ResultResponse {
  id: string;
  type: 'result';
  ms: number;
  items: TranslationItem[];
}

export interface ErrorResponse {
  id: string;
  type: 'error';
  code: ErrorCode;
  message: string;
}

export interface StatusResponse {
  id: string;
  type: 'status';
  hostVersion: string;
  claudeVersion: string | null;
  loggedIn: boolean;
  workers: number;
}

export interface ContestAnswer {
  /** Null when the post asks nothing to answer. */
  answer: string | null;
  /** The scrambled letters, when the question is a scrambled word. */
  letters: string | null;
}

export interface ContestResponse extends ContestAnswer {
  id: string;
  type: 'contest';
  ms: number;
}

export type HostResponse = ResultResponse | ErrorResponse | StatusResponse | ContestResponse;

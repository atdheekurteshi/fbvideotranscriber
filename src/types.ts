/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface TranscriptionRequest {
  url: string;
}

export interface TranscriptionResponse {
  success: boolean;
  title?: string;
  transcription?: string;
  error?: string;
}

export interface TranscriptionHistoryItem {
  id: string;
  url: string;
  title: string;
  transcription: string;
  timestamp: string;
  detectedLanguage?: string;
}

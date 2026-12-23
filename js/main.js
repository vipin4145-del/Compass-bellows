/**
 * Application entry point for Compass Bellows.
 * Performs startup validation, registers global error handlers, and boots the Game loop.
 */

import { Game } from './game.js';

let activeGame = null;

function displayFatalError(error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error('[Compass Bellows]', error);

  const banner = document.getElementById('error-banner');
  const messageEl = document.getElementById('error-message');
  if (banner && messageEl) {
    messageEl.textContent = message;
    banner.hidden = false;
  }
}

function registerGlobalErrorHandlers() {
  window.addEventListener('error', (event) => {
    displayFatalError(event.error ?? event.message ?? 'Unexpected runtime error.');
  });

  window.addEventListener('unhandledrejection', (event) => {
    displayFatalError(event.reason ?? 'Unhandled asynchronous error.');
  });
}

function init() {
  registerGlobalErrorHandlers();

  try {
    const canvas = document.getElementById('game-canvas');
    if (!(canvas instanceof HTMLCanvasElement)) {
      throw new Error('Could not find the #game-canvas element in index.html.');
    }

    if (!canvas.getContext('2d')) {
      throw new Error('Your browser does not support HTML5 2D Canvas rendering.');
    }

    activeGame = new Game(canvas, {
      onError: (error) => displayFatalError(error),
    });
    activeGame.start();

    window.addEventListener('beforeunload', () => {
      activeGame?.destroy();
      activeGame = null;
    });
  } catch (error) {
    displayFatalError(error);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}

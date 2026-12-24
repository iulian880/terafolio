import { useLayoutEffect, useRef, useState } from 'react';
import { googleCallback, deliverGoogleCallback } from './oauth';
export function GoogleReturn() {
  const response = useRef<ReturnType<typeof googleCallback> | null>(null);
  const [text, setText] = useState('Se verifică răspunsul de la Google…');
  useLayoutEffect(() => {
    // Strip the one-use authorization code from history before paint; retain it
    // only through StrictMode's immediate effect replay, not in module state.
    response.current ??= googleCallback();
    const close = deliverGoogleCallback(response.current, (message) => {
      response.current = null;
      setText(message);
    });
    return close;
  }, []);
  return (
    <main className="tf-auth-page">
      <section className="tf-page-card">
        <h1>Google Calendar</h1>
        <p role="status">{text}</p>
      </section>
    </main>
  );
}

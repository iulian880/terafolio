import { useState } from 'react';
import { I18nProvider } from 'react-aria-components';
import { RouterProvider } from 'react-router/dom';
import { createAppRouter } from './router';
import { ToastRegion } from './ui/Toast';

export function App() {
  const [router] = useState(createAppRouter);

  return (
    <I18nProvider locale="ro-RO">
      <RouterProvider router={router} />
      <ToastRegion />
    </I18nProvider>
  );
}

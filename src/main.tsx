import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import App from './App.tsx';
import { NavigationGuard } from './components/common/NavigationGuard';
import './index.css';
import { ConfirmationProvider } from './components/common/ConfirmDialog';
import { RouteErrorFallback } from './components/common/AppErrorBoundary';

const router = createBrowserRouter([
  {
    path: '*',
    element: <ConfirmationProvider><NavigationGuard><App /></NavigationGuard></ConfirmationProvider>,
    errorElement: <RouteErrorFallback />,
  },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);


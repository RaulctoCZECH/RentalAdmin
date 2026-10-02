import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import App from './App.tsx';
import { NavigationGuard } from './components/common/NavigationGuard';
import './index.css';
import { ConfirmationProvider } from './components/common/ConfirmDialog';

const router = createBrowserRouter([{ path: '*', element: <ConfirmationProvider><NavigationGuard><App /></NavigationGuard></ConfirmationProvider> }]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);


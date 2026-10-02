import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import App from './App.tsx';
import { NavigationGuard } from './components/common/NavigationGuard';
import './index.css';

const router = createBrowserRouter([{ path: '*', element: <NavigationGuard><App /></NavigationGuard> }]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);


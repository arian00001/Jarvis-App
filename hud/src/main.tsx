import { installNativeBridge } from "./nativeBridge";
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

installNativeBridge();

createRoot(document.getElementById('root')!).render(<App />);

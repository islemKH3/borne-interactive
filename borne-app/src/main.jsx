import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import Context from './Context.jsx';
import './styles.css';
const Root = /^\/context\/?$/.test(location.pathname) ? Context : App; // /context : supervision du contexte (capteurs, règles, journal)
document.documentElement.dataset.page = Root === Context ? 'ctx' : 'app'; // la page /context garde sa taille de texte ; la borne et le téléphone s'adaptent à l'écran
createRoot(document.getElementById('root')).render(<Root />);

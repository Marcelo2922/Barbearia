import React from 'react';
import { createRoot } from 'react-dom/client';
import Public from './Public.jsx';
import Admin from './Admin.jsx';
import './styles.css';
const p = location.pathname;
createRoot(document.getElementById('root')).render(p.startsWith('/admin') ? <Admin /> : <Public />);

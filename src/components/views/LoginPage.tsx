import React, { useState } from 'react';
import { Layers, Eye, EyeOff, CheckCircle2 } from 'lucide-react';

interface LoginPageProps {
  onLogin: () => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLogin }) => {
  const [email, setEmail] = useState('jana.novakova@firma.cz');
  const [password, setPassword] = useState('heslo1234');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onLogin();
  };

  return (
    <div className="min-h-screen w-full flex flex-col lg:flex-row bg-white font-sans">
      
      {/* Left Column (Form) */}
      <div className="w-full lg:w-1/2 flex flex-col relative px-8 py-10 bg-white">
        
        {/* Header / Logo */}
        <div className="flex items-center gap-3 mb-auto">
          <div className="bg-blue-600 p-2 rounded-lg text-white shadow-sm shadow-blue-600/20">
            <Layers className="w-6 h-6" />
          </div>
          <span className="text-slate-900 font-bold text-xl tracking-tight">Evidence pronájmů</span>
          <span className="bg-slate-100 text-slate-600 text-xs px-2 py-0.5 rounded font-medium border border-slate-200">v2.4</span>
        </div>

        {/* Form Container */}
        <div className="max-w-sm w-full mx-auto my-auto py-12">
          <h2 className="text-2xl font-bold text-slate-900 mb-2">Vítejte zpět</h2>
          <p className="text-sm text-slate-500 mb-8">Zadejte své přihlašovací údaje pro přístup do systému.</p>
          
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5" htmlFor="email">
                E-mailová adresa
              </label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full text-sm bg-white border border-slate-300 text-slate-900 placeholder-slate-400 rounded-lg px-4 py-2.5 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20 transition-colors"
                placeholder="zadejte e-mail"
                required
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5" htmlFor="password">
                Heslo
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full text-sm bg-white border border-slate-300 text-slate-900 placeholder-slate-400 rounded-lg px-4 py-2.5 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20 transition-colors pr-10"
                  placeholder="••••••••"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-600 hover:text-slate-600 transition-colors"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Remember me & Forgot password */}
            <div className="flex items-center justify-between pt-1 pb-2">
              <label className="flex items-center gap-2 cursor-pointer group">
                <div className="relative flex items-center justify-center">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="peer appearance-none w-4 h-4 border border-slate-300 rounded bg-white checked:bg-blue-600 checked:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20 transition-colors cursor-pointer"
                  />
                  <svg className="absolute w-3 h-3 text-white pointer-events-none opacity-0 peer-checked:opacity-100 transition-opacity" viewBox="0 0 14 10" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <path d="M1 5L5 9L13 1" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                </div>
                <span className="text-sm text-slate-600 group-hover:text-slate-900 transition-colors">
                  Pamatovat přihlášení
                </span>
              </label>
              <a href="#" className="text-sm text-blue-600 hover:text-blue-700 hover:underline transition-colors font-medium">
                Zapomenuté heslo?
              </a>
            </div>

            <button
              type="submit"
              className="w-full bg-blue-600 hover:bg-blue-700 text-white font-medium py-2.5 rounded-lg transition-all duration-150 shadow-sm active:scale-[0.98]"
            >
              Přihlásit se
            </button>
          </form>
        </div>

        {/* Footer */}
        <div className="mt-auto flex items-center justify-between text-xs text-slate-500">
          <span>&copy; 2026 Filip Vondráček</span>
          <span>Šifrované spojení</span>
        </div>
      </div>

      {/* Right Column (Brand Context) */}
      <div className="hidden lg:flex lg:w-1/2 bg-slate-50 border-l border-slate-200 flex-col justify-center items-center p-12 relative overflow-hidden">
        
        {/* Subtle decorative background pattern */}
        <div className="absolute inset-0 bg-[url('data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMjAiIGhlaWdodD0iMjAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PGNpcmNsZSBjeD0iMiIgY3k9IjIiIHI9IjEiIGZpbGw9InJnYmEoMTQ4LDE2MywxODQsMC4wNykiLz48L3N2Zz4=')]"></div>
        
        {/* Content Box */}
        <div className="relative z-10 max-w-lg w-full">
          <div className="bg-white rounded-2xl shadow-xl shadow-slate-200/50 border border-slate-200 p-10">
            <div className="w-12 h-12 bg-blue-50 rounded-xl flex items-center justify-center mb-6 border border-blue-100">
              <Layers className="w-6 h-6 text-blue-600" />
            </div>
            
            <h3 className="text-2xl font-bold text-slate-900 mb-2 leading-tight">
              Interní informační systém
            </h3>
            
            <p className="text-slate-500 text-lg mb-8">
              Centrální správa smluvních vztahů, evidence zařízení a finančních operací.
            </p>
            
            <ul className="space-y-5">
              <li className="flex items-start gap-4">
                <CheckCircle2 className="w-6 h-6 text-emerald-500 shrink-0 mt-0.5" />
                <span className="text-slate-600 text-lg">Správa klientského portfolia</span>
              </li>
              <li className="flex items-start gap-4">
                <CheckCircle2 className="w-6 h-6 text-emerald-500 shrink-0 mt-0.5" />
                <span className="text-slate-600 text-lg">Evidence zařízení a předpisů plateb</span>
              </li>
              <li className="flex items-start gap-4">
                <CheckCircle2 className="w-6 h-6 text-emerald-500 shrink-0 mt-0.5" />
                <span className="text-slate-600 text-lg">Přehled finančních toků a pokladny</span>
              </li>
            </ul>
          </div>
        </div>

      </div>
    </div>
  );
};

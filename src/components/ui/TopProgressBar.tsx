import React from 'react';
import { useApp } from '../../context/AppContext';

export const TopProgressBar: React.FC = () => {
  const { isFetching } = useApp();

  return (
    <div
      className={`fixed top-0 left-0 w-full h-[2px] z-[100] transition-opacity duration-300 pointer-events-none ${
        isFetching ? 'opacity-100' : 'opacity-0'
      }`}
    >
      <div className="h-full w-full bg-gradient-to-r from-blue-600 via-indigo-400 to-blue-600 shadow-[0_0_8px_rgba(37,99,235,0.6)] animate-[indeterminate_1.5s_infinite_linear] origin-left" />
    </div>
  );
};

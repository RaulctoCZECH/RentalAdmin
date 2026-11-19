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
      <div className="h-full w-full bg-primary shadow-card animate-[indeterminate_1.5s_infinite_linear] motion-reduce:animate-none origin-left" />
    </div>
  );
};

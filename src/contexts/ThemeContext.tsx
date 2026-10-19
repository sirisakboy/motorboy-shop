import React, { createContext, useContext, useState, useEffect } from 'react';

interface ThemeContextType {
  nightShiftEnabled: boolean;
  toggleNightShift: () => void;
  highContrastEnabled: boolean;
  toggleHighContrast: () => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [nightShiftEnabled, setNightShiftEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem('motorboy_night_shift');
    return saved ? JSON.parse(saved) : true;
  });

  const [highContrastEnabled, setHighContrastEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem('motorboy_high_contrast');
    return saved ? JSON.parse(saved) : false;
  });

  useEffect(() => {
    localStorage.setItem('motorboy_night_shift', JSON.stringify(nightShiftEnabled));
    if (nightShiftEnabled) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [nightShiftEnabled]);

  useEffect(() => {
    localStorage.setItem('motorboy_high_contrast', JSON.stringify(highContrastEnabled));
  }, [highContrastEnabled]);

  const toggleNightShift = () => setNightShiftEnabled((prev) => !prev);
  const toggleHighContrast = () => setHighContrastEnabled((prev) => !prev);

  return (
    <ThemeContext.Provider
      value={{
        nightShiftEnabled,
        toggleNightShift,
        highContrastEnabled,
        toggleHighContrast,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (!context) {
    return {
      nightShiftEnabled: true,
      toggleNightShift: () => {},
      highContrastEnabled: false,
      toggleHighContrast: () => {},
    };
  }
  return context;
};

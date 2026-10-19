import React from 'react';

interface AnimatedEmojiProps {
  emoji: string;
  className?: string;
}

export const AnimatedEmoji: React.FC<AnimatedEmojiProps> = ({ emoji, className = '' }) => {
  return (
    <span className={`inline-block transform hover:scale-125 transition-transform duration-200 cursor-default ${className}`}>
      {emoji}
    </span>
  );
};

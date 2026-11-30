import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

export const LiveQuizzesPage: React.FC = () => {
  const { isHost } = useAuth();
  return <Navigate to={isHost ? '/admin?tab=live' : '/quiz'} replace />;
};

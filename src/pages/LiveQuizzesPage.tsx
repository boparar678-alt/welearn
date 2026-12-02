import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

export const LiveQuizzesPage: React.FC = () => {
  const { isAdmin } = useAuth();
  return <Navigate to={isAdmin ? '/admin?tab=live' : '/quiz'} replace />;
};

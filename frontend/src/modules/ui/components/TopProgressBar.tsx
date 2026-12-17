import React from 'react'

interface TopProgressBarProps {
  isLoading: boolean
}

export const TopProgressBar: React.FC<TopProgressBarProps> = ({ isLoading }) => {
  if (!isLoading) return null

  return (
    <div className="ui-top-progress-container" aria-hidden="true">
      <div className="ui-top-progress-bar" />
    </div>
  )
}

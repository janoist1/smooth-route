export const ROUTES = {
  HOME: { path: '/', exact: true },
  ABOUT: { path: '/rolunk', exact: true },
  TRAINING_LIST: { path: '/training', exact: true },
  QUICK_LABEL: { path: '/training/quick', exact: true },
  SUSPECT_SEGMENTS: { path: '/training/segments', exact: true },
  TRAINING_REVIEW: { path: '/training/:id/review', exact: true },
  SETTINGS: { path: '/settings', exact: true },
  ADMIN: { path: '/admin', exact: true },
  RESEARCH_PARTICIPANTS: { path: '/admin/kutatas', exact: true },
  SURVEY: { path: '/survey', exact: true },
} as const

export const buildPath = (route: { path: string }, params?: Record<string, string | number>) => {
  if (!params) return route.path
  let path = route.path
  Object.entries(params).forEach(([key, value]) => {
    path = path.replace(`:${key}`, String(value))
  })
  return path
}

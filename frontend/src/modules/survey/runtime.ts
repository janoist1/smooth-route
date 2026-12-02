import { configureStore } from '@reduxjs/toolkit'
import createSagaMiddleware from 'redux-saga'
import { all } from 'redux-saga/effects'
import reducer from './slice'
import sagas from './sagas'

/** Loaded only with the guarded page. The map never imports survey code. */
export function createSurveyRuntime() {
  const middleware = createSagaMiddleware()
  const store = configureStore({
    reducer: { survey: reducer },
    middleware: defaults => defaults().concat(middleware),
  })
  const task = middleware.run(function* () { yield all(sagas) })
  return { store, task }
}

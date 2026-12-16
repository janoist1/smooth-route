import React from 'react'
import ReactDOM from 'react-dom/client'
import { Provider } from 'react-redux'
import { ApolloProvider } from '@apollo/client/react'
import { AuthProvider, ViewerProvider } from 'modules/auth'
import { store } from './store'
import { client } from './modules/graphql/client'
import App from './components/App'
import { captureResearchCodeFromUrl } from 'modules/research'
import './index.css'
import './styles/tokens.css'

// `/#kutatas=<code>`: keep the code, drop it from the address bar before
// anything renders or is requested.
captureResearchCodeFromUrl()

const strictMode = false // TODO: use strict mode in some configurations
const Fragment = strictMode ? React.StrictMode : React.Fragment

ReactDOM.createRoot(document.getElementById('root')!).render(
  <Fragment>
    <Provider store={store}>
      <AuthProvider>
        <ApolloProvider client={client}>
          <ViewerProvider>
            <App />
          </ViewerProvider>
        </ApolloProvider>
      </AuthProvider>
    </Provider>
  </Fragment>,
)

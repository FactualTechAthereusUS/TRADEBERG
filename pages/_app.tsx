import '../styles/globals.css'
import type { AppProps } from 'next/app'
import { useEffect } from 'react'

export default function App({ Component, pageProps }: AppProps) {
  useEffect(() => {
    const onRejection = (e: PromiseRejectionEvent) => {
      try {
        const msg = String((e as any)?.reason?.message || (e as any)?.reason || '')
        const stack = String((e as any)?.reason?.stack || '')
        if (msg.includes('Failed to connect to MetaMask') || stack.includes('chrome-extension://')) {
          e.preventDefault()
        }
      } catch {}
    }
    const onError = (e: ErrorEvent) => {
      try {
        const src = (e as any)?.filename || ''
        if (typeof src === 'string' && src.startsWith('chrome-extension://')) {
          e.preventDefault()
        }
      } catch {}
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('unhandledrejection', onRejection)
      window.addEventListener('error', onError)
    }
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('unhandledrejection', onRejection)
        window.removeEventListener('error', onError)
      }
    }
  }, [])
  return <Component {...pageProps} />
}

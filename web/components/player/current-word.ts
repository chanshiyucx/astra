'use client'

import { createContext } from 'react'

// Only the active sentence subscribes to word changes within a sentence.
export const CurrentWord = createContext(-1)

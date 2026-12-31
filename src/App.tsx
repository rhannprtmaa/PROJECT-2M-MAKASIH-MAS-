import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { RootLayout } from '@/components/layout/root-layout'
import HomePage from '@/pages/home-page'
import BlogPage from '@/pages/blog-page'
import ArticlePage from '@/pages/article-page'
import PrivacyPage from '@/pages/privacy-page'
import NotFoundPage from '@/pages/not-found-page'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<RootLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/blog" element={<BlogPage />} />
          <Route path="/blog/:slug" element={<ArticlePage />} />
          <Route path="/kebijakan-privasi" element={<PrivacyPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}

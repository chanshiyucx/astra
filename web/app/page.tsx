import { MobileHeader } from '@/components/shell/nav'
import { ResumeLesson } from '@/components/shell/resume-lesson'
import { getCatalog } from '@/lib/content'

export default async function Home() {
  const { lessons } = await getCatalog()
  return (
    <>
      <ResumeLesson lessons={lessons.map((l) => l.id)} />
      <MobileHeader title="Astra" />
      <div className="flex flex-1 items-center justify-center p-8 text-sm text-subtle">
        <p>从左侧选择一课，开始跟读</p>
      </div>
    </>
  )
}

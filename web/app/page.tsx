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
        <p className="md:hidden">打开左上角的菜单，选择一课开始跟读</p>
        <p className="max-md:hidden">从左侧选择一课，开始跟读</p>
      </div>
    </>
  )
}

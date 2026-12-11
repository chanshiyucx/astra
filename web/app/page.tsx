import { MobileHeader } from '@/components/nav'

export default function Home() {
  return (
    <>
      <MobileHeader title="Astra" />
      <div className="flex flex-1 items-center justify-center p-8 text-sm text-subtle">
        <p className="md:hidden">打开左上角的菜单，选择一课开始跟读</p>
        <p className="max-md:hidden">从左侧选择一课，开始跟读</p>
      </div>
    </>
  )
}

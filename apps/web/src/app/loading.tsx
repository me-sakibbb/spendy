import { SpendyLoader } from '@spendy/ui'

export default function Loading() {
  return (
    <div className="bg-background flex min-h-screen flex-1 items-center justify-center">
      <SpendyLoader variant="splash" />
    </div>
  )
}

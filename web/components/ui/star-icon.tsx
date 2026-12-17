import { StarFilled } from '@mingcute/react/core-filled/star'
import { StarRegular } from '@mingcute/react/core-regular/star'

/** Filled once the sentence is a favorite. */
export function StarIcon({
  filled,
  size = 16,
  className,
}: {
  filled: boolean
  size?: number
  className?: string
}) {
  const Icon = filled ? StarFilled : StarRegular
  return <Icon size={size} aria-hidden className={className} />
}

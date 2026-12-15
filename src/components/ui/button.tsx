import { cva, type VariantProps } from 'class-variance-authority'
import { twMerge } from 'tailwind-merge'
import type { ButtonHTMLAttributes } from 'react'
const variants = cva(
  'inline-flex items-center justify-center gap-2 rounded-[10px] text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed',
  {
    variants: {
      variant: {
        primary: 'bg-[#e84821] text-white hover:bg-[#ce3a16]',
        outline: 'border border-[#e5e3df] bg-white text-[#403e3a] hover:bg-[#f5f4f0]',
        ghost: 'hover:bg-black/5 text-[#57534e]',
      },
      size: { default: 'px-4 h-10', small: 'px-3 h-9', icon: 'size-10' },
    },
    defaultVariants: { variant: 'primary', size: 'default' },
  },
)
export function Button({
  variant,
  size,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof variants>) {
  return <button type="button" className={twMerge(variants({ variant, size }), className)} {...props} />
}

# Login Page Project

A modern Next.js login application built with React 19, TypeScript, and Tailwind CSS.

## Project Overview

- **Framework**: Next.js 15.5.18
- **UI Library**: React 19 with Radix UI components
- **Styling**: Tailwind CSS 4.x with custom theme
- **Font**: Inter (all text)
- **Form Handling**: React Hook Form with Zod validation
- **Package Manager**: pnpm

## Architecture

### Directory Structure

```
/app              - Next.js app router pages and layouts
/components       - Reusable React components
/hooks            - Custom React hooks
/lib              - Utility functions and helpers
/public           - Static assets (images, icons)
/styles           - Global stylesheets
```

### Key Files

- `app/layout.tsx` - Root layout with Inter font configuration
- `app/page.tsx` - Main login page
- `app/globals.css` - Global styles and Tailwind theme
- `next.config.mjs` - Next.js configuration
- `tailwind.config.js` - Tailwind CSS configuration (if exists)

## Design System

- **Color Theme**: Blue-based (primary: oklch(0.5 0.2 240))
- **Typography**: Inter font family
- **Spacing**: Based on Tailwind's default scale
- **Border Radius**: 0.5rem default

## Development

### Running the Project

```bash
cd /Users/krishnabhatnagar/login-page
pnpm dev
```

Server runs on `http://localhost:3001` (or next available port)

### Building for Production

```bash
pnpm build
pnpm start
```

## Dependencies

### Core
- `next`: 15.5.18
- `react`: ^19
- `react-dom`: ^19
- `typescript`: ^5

### UI Components
- `@radix-ui/*`: Component primitives (accordion, dialog, dropdown, etc.)
- `lucide-react`: Icon library
- `sonner`: Toast notifications

### Forms & Validation
- `react-hook-form`: Form state management
- `@hookform/resolvers`: Form validation resolvers
- `zod`: Schema validation

### Styling
- `tailwindcss`: ^4.1.9
- `@tailwindcss/postcss`: ^4.1.9
- `class-variance-authority`: Component variant utilities
- `tailwind-merge`: Utility class merging

### Other
- `next-themes`: Theme provider (light/dark mode)
- `date-fns`: Date utilities
- `clsx`: Conditional class names
- `cmdk`: Command menu
- `recharts`: Charts library

## Code Style

- **Language**: TypeScript with strict mode
- **Components**: Functional React components with hooks
- **Styling**: Tailwind CSS utility classes
- **Naming**: camelCase for variables/functions, PascalCase for components
- **Imports**: Absolute imports from root (when configured)

## Fonts

All fonts throughout the application use **Inter** from Google Fonts.

Font configuration in `app/layout.tsx`:
```tsx
import { Inter } from "next/font/google"

const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
})
```

CSS variable: `--font-inter` and `--font-sans`

## Color Palette (CSS Variables)

- `--background`: Main background color
- `--foreground`: Main text color
- `--primary`: Primary blue color (oklch(0.5 0.2 240))
- `--secondary`: Secondary color
- `--accent`: Accent color
- `--destructive`: Error/delete actions
- `--muted`: Muted text/elements
- `--border`: Border color
- `--input`: Input field background
- `--ring`: Focus ring color

## Tips for Working on This Project

1. **Components**: Use Radix UI primitives as base for accessible components
2. **Forms**: Leverage React Hook Form + Zod for type-safe form validation
3. **Styling**: Always use Tailwind utility classes; avoid custom CSS when possible
4. **Responsive**: Design mobile-first using Tailwind breakpoints (sm, md, lg, xl)
5. **Icons**: Use Lucide React icons for consistency
6. **Types**: Ensure all components are properly typed with TypeScript
7. **Theme**: Dark mode support available via `next-themes`

## Git Notes

- No special branching strategy currently defined
- Commits should be descriptive and focused

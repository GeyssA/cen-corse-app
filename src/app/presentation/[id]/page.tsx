import PresentationClient from './PresentationClient'
import { employeesData } from './employeesData'

export async function generateStaticParams() {
  return employeesData.map(({ id }) => ({ id }))
}

interface PresentationPageProps {
  /** Next 15 : les paramètres de route sont une Promise. */
  params: Promise<{ id: string }>
}

export default async function PresentationPage({ params }: PresentationPageProps) {
  const { id } = await params
  return <PresentationClient id={id} />
}

import { expect, it } from 'vitest'
import type { TodayStudySlot, TodayStudyTask } from '@/api/studyplan'
import { nextStudyTask, practiceTaskLink, reviewRound } from './practiceTask'

const task: TodayStudyTask = { id: 'words', title: '复习', path: '/words/review', minutes: 10, description: '', completed: false,
  progress: { kind: 'word_review', level: 'N5', target: 17, completed: 4, due_remaining: 36 } }
const reading = { ...task, id: 'reading', path: '/lesson', progress: undefined }
const slot: TodayStudySlot = { id: 'lunch', title: '午间', time: '12:00', duration_minutes: 20, tasks: [reading, task] }

it.each([
  [17, 4, 36, 13],
  [20, 0, 130, 20],
  [11, 2, 5, 5],
  [11, 11, 5, 0],
  [11, 0, 0, 0],
  [300, 0, 500, 200],
])('uses target %d, done %d and due %d for the review round', (goal, done, due, round) => {
  expect(reviewRound(goal, done, due)).toBe(round)
})

it('preserves the planned queue and limits the first round to remaining work', () => {
  expect(practiceTaskLink(task, slot.id)).toBe('/words/review?level=N5&queue=review&plan_slot=lunch&plan_task=words&limit=13')
})

it('resumes unfinished practice, skips done tasks, and preserves slot identity', () => {
  expect(nextStudyTask([slot])).toMatchObject({ slotID: 'lunch', task })
  expect(nextStudyTask([{ ...slot, tasks: [reading, { ...task, completed: true }] }])?.task).toEqual(reading)
  expect(nextStudyTask([{ ...slot, tasks: [{ ...task, completed: true }] }])).toBeUndefined()
})

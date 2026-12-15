import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { isLessonPath, lessonPath, parseLessonPath } from './paths.ts'

describe('paths', () => {
  it('encodes and decodes lesson slugs including reserved characters', () => {
    const href = lessonPath('01 a/b?c')
    assert.equal(href, '/lessons/01%20a%2Fb%3Fc')
    assert.equal(isLessonPath(href), true)
    assert.equal(parseLessonPath(href), '01 a/b?c')
  })

  it('ignores non-lesson paths and nested lesson subpaths', () => {
    assert.equal(isLessonPath('/favorites'), false)
    assert.equal(parseLessonPath('/favorites'), null)
    assert.equal(parseLessonPath('/lessons/'), null)
    assert.equal(parseLessonPath('/lessons/a/b'), null)
    assert.equal(parseLessonPath('/lessons/%E0%A4%A'), '%E0%A4%A')
  })
})

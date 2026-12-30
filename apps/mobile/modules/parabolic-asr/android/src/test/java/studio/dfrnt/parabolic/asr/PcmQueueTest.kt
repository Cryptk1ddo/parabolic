package studio.dfrnt.parabolic.asr

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PcmQueueTest {
  private fun chunk(value: Int, size: Int = 1_600) = ShortArray(size) { value.toShort() }

  private fun drain(queue: PcmQueue) = generateSequence { queue.poll() }.toList()

  @Test fun keepsOrder() {
    val queue = PcmQueue()
    queue.offer(chunk(1))
    queue.offer(chunk(2))
    queue.offer(chunk(3))
    assertEquals(listOf(1, 2, 3), drain(queue).map { it[0].toInt() })
    assertNull(queue.poll())
  }

  @Test fun stopsAt480000SamplesAndSaysSoOnce() {
    val queue = PcmQueue()
    val reports = (1..300).map { queue.offer(chunk(1)) }
    assertEquals(1, reports.count { it })
    assertTrue(reports.last())

    val late = chunk(2)
    assertFalse(queue.offer(late))
    assertArrayEquals(ShortArray(1_600), late)
    assertEquals(480_000, drain(queue).sumOf { it.size })
  }

  @Test fun keepsOnlyWhatFitsAndZeroesTheRest() {
    val queue = PcmQueue(capacity = 5)
    val first = chunk(1, 3)
    val second = chunk(2, 3)
    assertFalse(queue.offer(first))
    assertTrue(queue.offer(second))
    assertArrayEquals(ShortArray(3), second)
    assertEquals(listOf(3, 2), drain(queue).map { it.size })
  }

  @Test fun drainingDoesNotMakeRoom() {
    val queue = PcmQueue(capacity = 3)
    assertTrue(queue.offer(chunk(1, 3)))
    drain(queue)
    assertFalse(queue.offer(chunk(1, 3)))
    assertNull(queue.poll())
  }

  @Test fun clearLeavesEveryArrayZero() {
    val queue = PcmQueue()
    val held = listOf(chunk(1), chunk(2))
    held.forEach { queue.offer(it) }
    queue.clear()
    held.forEach { assertArrayEquals(ShortArray(1_600), it) }
    assertNull(queue.poll())

    // A read that was already on its way when the recording was thrown away.
    val late = chunk(3)
    assertFalse(queue.offer(late))
    assertArrayEquals(ShortArray(1_600), late)
    assertNull(queue.poll())
  }
}

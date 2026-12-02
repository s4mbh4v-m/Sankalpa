package com.sankalpa.personal.wear.data

import android.annotation.SuppressLint
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.util.Log
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/**
 * Durable persisted Android JobService that triggers offline outbox synchronization
 * automatically after watch restarts or temporary Bluetooth disconnections.
 */
@SuppressLint("SpecifyJobSchedulerIdRange")
class WatchSyncJobService : JobService() {
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var activeJob: Job? = null

    companion object {
        private const val TAG = "WatchSyncJobService"
        private const val SYNC_JOB_ID = 7042

        fun scheduleSync(context: Context) {
            try {
                val appContext = context.applicationContext
                val scheduler = appContext.getSystemService(JobScheduler::class.java) ?: return
                val alreadyScheduled = scheduler.allPendingJobs.any { it.id == SYNC_JOB_ID }
                if (alreadyScheduled) return

                val info = JobInfo.Builder(
                    SYNC_JOB_ID,
                    ComponentName(appContext, WatchSyncJobService::class.java)
                )
                    .setPersisted(true)
                    .setMinimumLatency(3_000L)
                    .setBackoffCriteria(20_000L, JobInfo.BACKOFF_POLICY_EXPONENTIAL)
                    .build()

                val res = scheduler.schedule(info)
                Log.d(TAG, "Scheduled WatchSyncJobService result=$res")
            } catch (e: Exception) {
                Log.w(TAG, "Unable to schedule WatchSyncJobService: ${e.message}")
            }
        }

        fun cancelSync(context: Context) {
            try {
                val scheduler = context.applicationContext.getSystemService(JobScheduler::class.java)
                scheduler?.cancel(SYNC_JOB_ID)
            } catch (e: Exception) {
                Log.w(TAG, "Unable to cancel WatchSyncJobService: ${e.message}")
            }
        }
    }

    override fun onStartJob(params: JobParameters?): Boolean {
        activeJob?.cancel()
        activeJob = serviceScope.launch {
            val manager = WatchSyncManager.getInstance(applicationContext)
            manager.syncAllNow("job_scheduler")
            val stillPending = WatchDatabaseHelper.getInstance(applicationContext).getPendingCount() > 0
            jobFinished(params, stillPending)
        }
        return true
    }

    override fun onStopJob(params: JobParameters?): Boolean {
        activeJob?.cancel()
        return true
    }

    override fun onDestroy() {
        super.onDestroy()
        serviceScope.cancel()
    }
}

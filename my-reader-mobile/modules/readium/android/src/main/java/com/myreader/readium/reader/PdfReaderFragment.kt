package com.myreader.readium.reader

import android.graphics.Color as AndroidColor
import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import androidx.fragment.app.commitNow
import androidx.lifecycle.ViewModelProvider
import com.myreader.readium.R
import com.github.barteksc.pdfviewer.PDFView
import com.github.barteksc.pdfviewer.util.FitPolicy
import kotlinx.coroutines.CompletableDeferred
import org.readium.adapter.pdfium.navigator.PdfiumEngineProvider
import org.readium.adapter.pdfium.navigator.PdfiumPreferences
import org.readium.adapter.pdfium.navigator.PdfiumPreferencesEditor
import org.readium.adapter.pdfium.navigator.PdfiumSettings
import org.readium.r2.navigator.Navigator
import org.readium.r2.navigator.pdf.PdfNavigatorFragment
import org.readium.r2.navigator.pdf.PdfNavigatorFactory
import org.readium.r2.navigator.preferences.Fit
import org.readium.r2.shared.publication.Locator
import org.readium.r2.shared.publication.Publication

class PdfReaderFragment : VisualReaderFragment(), PdfNavigatorFragment.Listener {

    override lateinit var model: ReaderViewModel
    override lateinit var navigator: Navigator

    private lateinit var factory: ReaderViewModel.Factory
    private var navigatorFactory: PdfNavigatorFactory<PdfiumSettings, PdfiumPreferences, PdfiumPreferencesEditor>? = null
    private var pendingPreferences: PdfiumPreferences? = null
    private lateinit var userPreferences: PdfiumPreferences
    private val firstPageDrawn = CompletableDeferred<Unit>()
    private val drawnImagePages = mutableSetOf<Int>()
    var visibleImagePages: List<Int> = emptyList()
        private set

    override suspend fun awaitNavigatorReady() {
        firstPageDrawn.await()
    }

    fun initFactory(publication: Publication, initialLocation: Locator?) {
        factory = ReaderViewModel.Factory(publication, initialLocation)
    }

    fun updatePreferences(pdfPreferences: PdfiumPreferences) {
        userPreferences = pdfPreferences

        if (::navigator.isInitialized) {
            (navigator as? PdfNavigatorFragment<PdfiumSettings, PdfiumPreferences>)?.submitPreferences(userPreferences)
            pendingPreferences = null
        } else {
            pendingPreferences = pdfPreferences
        }
    }

    // Background color for the PDF letterbox, applied via the actual PDFView child.
    private var readerBackgroundColorString: String? = null

    override fun setReaderBackgroundColor(colorString: String?) {
        super.setReaderBackgroundColor(colorString)
        readerBackgroundColorString = colorString
        applyPdfBackgroundColor()
    }

    private fun applyPdfBackgroundColor() {
        val colorString = readerBackgroundColorString ?: return
        val colorInt = try {
            AndroidColor.parseColor(colorString)
        } catch (e: IllegalArgumentException) {
            android.util.Log.w("PdfReaderFragment", "Invalid PDF background color: $colorString")
            return
        }
        findPdfView()?.let {
            it.setBackgroundColor(colorInt)
            it.postInvalidate()
        }
    }

    private fun findPdfView(): PDFView? {
        return findPdfViewIn(view)
    }

    private fun findPdfViewIn(root: View?): PDFView? {
        if (root == null) return null
        if (root is PDFView) return root
        if (root is ViewGroup) {
            for (i in 0 until root.childCount) {
                findPdfViewIn(root.getChildAt(i))?.let { return it }
            }
        }
        return null
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        check(::factory.isInitialized) { "PdfReaderFragment factory was not initialized" }
        ViewModelProvider(this, factory)
            .get(ReaderViewModel::class.java)
            .let { model = it }

        navigatorFactory = PdfNavigatorFactory(
            publication = model.publication,
            pdfEngineProvider = PdfiumEngineProvider(
                listener = object : PdfiumEngineProvider.Listener {
                    override fun onConfigurePdfView(configurator: PDFView.Configurator) {
                        val activePreferences =
                            if (::userPreferences.isInitialized) userPreferences else pendingPreferences
                        val fitContain = activePreferences?.fit != Fit.WIDTH
                        val isPaged = activePreferences?.scroll != true
                        configurator
                            .pageFitPolicy(if (fitContain) FitPolicy.BOTH else FitPolicy.WIDTH)
                            .fitEachPage(fitContain)
                            .autoSpacing(fitContain && isPaged)

                        // Wait for initial render before JS restores a locator.
                        configurator.onDrawAll { canvas, width, height, page ->
                            firstPageDrawn.complete(Unit)
                            if (android.graphics.RectF.intersects(android.graphics.RectF(canvas.clipBounds), android.graphics.RectF(0f, 0f, width, height))) {
                                drawnImagePages.add(page + 1)
                            }
                        }.onDraw { _, _, _, _ ->
                            visibleImagePages = drawnImagePages.sorted()
                            drawnImagePages.clear()
                        }
                    }
                }
            )
        )

        childFragmentManager.fragmentFactory = navigatorFactory!!.createFragmentFactory(
            initialLocator = model.initialLocation,
            initialPreferences = pendingPreferences,
            listener = this
        )
        super.onCreate(savedInstanceState)
    }

    override fun onCreateView(
        inflater: LayoutInflater,
        container: ViewGroup?,
        savedInstanceState: Bundle?
    ): View? {
        val view = super.onCreateView(inflater, container, savedInstanceState)
        val tag = getString(R.string.pdf_navigator_tag)
        if (savedInstanceState == null) {
            childFragmentManager.commitNow {
                add(R.id.fragment_reader_container, PdfNavigatorFragment::class.java, Bundle(), tag)
            }
        }
        navigator = childFragmentManager.findFragmentByTag(tag) as Navigator

        pendingPreferences?.let { updatePreferences(it) }

        return view
    }

    companion object {
        fun newInstance() = PdfReaderFragment()
    }
}

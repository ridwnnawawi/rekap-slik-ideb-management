; Hook installer NSIS (tauri.conf.json bundle.windows.nsis.installerHooks).
; Nama produk berganti menjadi "Rekap SLIK & Ideb Management". Tauri menyimpan kunci uninstall per nama produk,
; jadi pemasangan lama "Rekap SLIK" (kantor) dan "iDeb Recap" (publik) tidak otomatis tertimpa.
; Setelah pemasangan baru selesai, program lama, pintasannya dan entri uninstall-nya dibersihkan TANPA menjalankan
; uninstaller lama: uninstaller lama punya pilihan "hapus data aplikasi" yang bisa menghapus data yang sekarang dipakai
; produk baru. Data aplikasi (%APPDATA%) tidak pernah disentuh di sini.

!macro RSIM_REMOVE_OLD OLDNAME OLDEXE
  Push $R6
  Push $R7
  Push $R8
  StrCpy $R6 "Software\Microsoft\Windows\CurrentVersion\Uninstall\${OLDNAME}"
  ReadRegStr $R7 SHCTX "$R6" "InstallLocation"
  ${If} $R7 != ""
    ; InstallLocation ditulis dengan tanda kutip
    StrCpy $R8 $R7 1
    ${If} $R8 == '"'
      StrCpy $R7 $R7 "" 1
      StrCpy $R7 $R7 -1
    ${EndIf}
    ${If} $R7 != $INSTDIR
      ReadRegStr $R8 SHCTX "$R6" "MainBinaryName"
      ${If} $R8 == ""
        StrCpy $R8 "${OLDEXE}"
      ${EndIf}
      Delete "$R7\$R8"
      ${IfNot} ${FileExists} "$R7\$R8"
        Delete "$R7\uninstall.exe"
        RMDir "$R7"
        DeleteRegKey SHCTX "$R6"
        DeleteRegKey SHCTX "Software\${MANUFACTURER}\${OLDNAME}"
        Delete "$DESKTOP\${OLDNAME}.lnk"
        Delete "$SMPROGRAMS\${OLDNAME}.lnk"
        DetailPrint "Pemasangan lama ${OLDNAME} dibersihkan (data tetap ada)."
      ${Else}
        DetailPrint "${OLDNAME} masih berjalan, pemasangan lamanya dibiarkan."
      ${EndIf}
    ${EndIf}
  ${EndIf}
  Pop $R8
  Pop $R7
  Pop $R6
!macroend

!macro NSIS_HOOK_POSTINSTALL
  !insertmacro RSIM_REMOVE_OLD "Rekap SLIK" "rekap-slik.exe"
  !insertmacro RSIM_REMOVE_OLD "iDeb Recap" "ideb-recap.exe"
!macroend

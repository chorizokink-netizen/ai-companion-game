#include "MetaHumanPoseCapture.h"
#include "Animation/AnimSequence.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Misc/FileHelper.h"
#include "Modules/ModuleManager.h"
#include "SkeletalRenderPublic.h"

IMPLEMENT_MODULE(FDefaultModuleImpl, MetaHumanPoseBake)

int32 UMetaHumanPoseCapture::SaveCurrentPose(
    USkeletalMeshComponent* Face, int32 Lod, const FString& FileName)
{
    if (!IsValid(Face) || !Face->IsRegistered() || !Face->GetSkeletalMeshAsset()
        || Lod < 0 || Lod >= Face->GetSkeletalMeshAsset()->GetLODNum())
    {
        return 0;
    }
    TArray<FFinalSkinVertex> Vertices;
    Face->GetCPUSkinnedVertices(Vertices, Lod);
    if (Vertices.IsEmpty())
    {
        return 0;
    }
    FString Obj;
    Obj.Reserve(Vertices.Num() * 48);
    Obj += TEXT("# UE mesh-local centimeters, fixed render vertex index order\n");
    for (const FFinalSkinVertex& Vertex : Vertices)
    {
        const FVector3f P = Vertex.Position;
        if (P.ContainsNaN()) { return 0; }
        Obj.Appendf(TEXT("v %.8f %.8f %.8f\n"), P.X, P.Y, P.Z);
    }
    return FFileHelper::SaveStringToFile(Obj, *FileName, FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM)
        ? Vertices.Num() : 0;
}

int32 UMetaHumanPoseCapture::SaveClipSample(USkeletalMeshComponent* Face, UAnimSequence* Clip,
    float TimeSeconds, int32 Lod, const FString& FileName)
{
    if (!IsValid(Face) || !IsValid(Clip) || !Face->IsRegistered()
        || !FMath::IsFinite(TimeSeconds) || TimeSeconds < 0.0f
        || TimeSeconds > Clip->GetPlayLength() + 0.0001f)
    {
        return 0;
    }
    // The UE component forced LOD is one-based; the CPU vertex API is zero-based.
    Face->SetForcedLOD(Lod + 1);
    Face->SetAnimationMode(EAnimationMode::AnimationSingleNode);
    Face->SetAnimation(Clip);
    Face->SetPosition(TimeSeconds, false);
    Face->TickAnimation(0.0f, false);
    Face->RefreshBoneTransforms(nullptr);
    return SaveCurrentPose(Face, Lod, FileName);
}

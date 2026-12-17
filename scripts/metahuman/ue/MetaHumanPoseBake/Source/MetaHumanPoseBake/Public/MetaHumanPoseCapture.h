#pragma once

#include "CoreMinimal.h"
#include "Kismet/BlueprintFunctionLibrary.h"
#include "MetaHumanPoseCapture.generated.h"

class UAnimSequence;
class USkeletalMeshComponent;

UCLASS()
class METAHUMANPOSEBAKE_API UMetaHumanPoseCapture : public UBlueprintFunctionLibrary
{
    GENERATED_BODY()
public:
    /** Export mesh-space positions of the current evaluated pose, in UE cm and vertex order. */
    UFUNCTION(BlueprintCallable, Category = "MetaHuman Pose Bake")
    static int32 SaveCurrentPose(USkeletalMeshComponent* Face, int32 Lod, const FString& FileName);

    /** Operates on a disposable actor only; switches its Face to single-node playback. */
    UFUNCTION(BlueprintCallable, Category = "MetaHuman Pose Bake")
    static int32 SaveClipSample(USkeletalMeshComponent* Face, UAnimSequence* Clip,
        float TimeSeconds, int32 Lod, const FString& FileName);
};
